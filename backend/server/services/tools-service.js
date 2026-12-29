import { getPalette } from './imaging/palettes.js';
import { imageInfo, quantize, reduceColors } from './imaging/pixelate.js';
import { decodeDataUrl } from './imaging/base64.js';
import {
  animate,
  base64FromJson,
  createCharacter,
  createTileset,
  downloadCharacterRotations,
  editImage,
  pollJob,
  reduceColors as pixellabReduceColors,
  removeBackground,
} from './providers/pixellab.js';
import { saveSingleImage, saveFrameSet } from './result-service.js';
import * as jobStore from './job-store.js';
import { addGalleryItem } from './gallery-store.js';
import { writeOutput } from './output-store.js';
import { AppError } from '../utils/errors.js';
import { createLogger } from '../logger.js';
import { randomUUID } from 'node:crypto';

const log = createLogger('tools');

export function startToolJob(tool, payload) {
  const job = jobStore.createJob({
    mode: tool,
    provider: tool === 'tileset' || tool === 'character' || tool === 'animate' || tool === 'edit' ? 'pixellab' : payload.provider,
    prompt: describePrompt(tool, payload),
    width: payload.size || payload.width || payload.tileSize || null,
    height: payload.size || payload.height || payload.tileSize || null,
    palette: payload.palette || 'none',
  });

  runTool(job.id, tool, payload).catch((error) => {
    log.error(`Tool ${tool} crashed for ${job.id}`, error);
    jobStore.updateJob(job.id, {
      status: 'failed',
      error: { code: 'internal_error', message: 'Tool failed unexpectedly.' },
    });
  });

  return job;
}

function describePrompt(tool, payload) {
  if (tool === 'character' || tool === 'edit' || tool === 'animate') return payload.description || payload.action || tool;
  if (tool === 'tileset') return `${payload.lowerDescription} → ${payload.upperDescription}`;
  return payload.operation || tool;
}

async function runTool(jobId, tool, payload) {
  const onProgress = (message) => jobStore.addProgress(jobId, message);
  jobStore.updateJob(jobId, { status: 'running' });

  try {
    const result = await execute(tool, payload, onProgress, jobId);
    jobStore.updateJob(jobId, {
      status: 'completed',
      images: result.images || [],
      meta: result.meta || null,
    });
    log.info(`Tool ${tool} job ${jobId} completed.`);
  } catch (error) {
    log.warn(`Tool ${tool} job ${jobId} failed: ${error.message}`);
    jobStore.updateJob(jobId, {
      status: 'failed',
      error: { code: error.code || 'tool_failed', message: error.message },
    });
  }
}

async function execute(tool, payload, onProgress, jobId) {
  switch (tool) {
    case 'character':
      return runCharacter(payload, onProgress, jobId);
    case 'animate':
      return runAnimate(payload, onProgress, jobId);
    case 'tileset':
      return runTileset(payload, onProgress, jobId);
    case 'edit':
      return runEdit(payload, onProgress, jobId);
    default:
      throw new AppError(400, `Unknown tool: ${tool}`, 'unknown_tool');
  }
}

async function runCharacter(payload, onProgress, jobId) {
  const created = await createCharacter(payload, onProgress);
  onProgress('Waiting for PixelLab character rotations...');
  await pollJob(created.backgroundJobId, onProgress);

  onProgress('Downloading rotations...');
  const { buffers, labels, detail } = await downloadCharacterRotations(created.characterId);
  if (!buffers.length) throw new AppError(502, 'PixelLab returned no rotations.', 'pixellab_empty');

  const saved = await saveFrameSet({
    buffers,
    labels,
    jobId,
    tool: 'character',
    prompt: payload.description,
    meta: {
      provider: 'pixellab',
      model: 'create-character-v3',
      characterId: created.characterId,
      directions: labels.length,
      view: detail?.view || payload.view,
    },
    palette: payload.palette,
    seed: payload.seed,
  });

  return { images: saved.images, meta: { model: 'create-character-v3', characterId: created.characterId, frames: saved.frames } };
}

async function runAnimate(payload, onProgress, jobId) {
  const created = await animate(payload, onProgress);
  onProgress('Generating animation frames...');
  const job = await pollJob(created.backgroundJobId, onProgress);
  const images = base64FromJson(job?.last_response);
  if (!images.length) throw new AppError(502, 'PixelLab returned no animation frames.', 'pixellab_empty');

  const saved = await saveFrameSet({
    buffers: images,
    labels: images.map((_, index) => `frame ${index + 1}`),
    jobId,
    tool: 'animate',
    prompt: payload.action,
    meta: { provider: 'pixellab', model: 'animate-with-text-v3', frameCount: images.length },
    palette: payload.palette,
    seed: payload.seed,
  });

  return { images: saved.images, meta: { model: 'animate-with-text-v3', frames: saved.frames } };
}

async function runTileset(payload, onProgress, jobId) {
  const result = await createTileset(payload, onProgress);
  const saved = await saveSingleImage({
    buffer: result.buffer,
    jobId,
    tool: 'tileset',
    prompt: `${payload.lowerDescription} → ${payload.upperDescription}`,
    meta: result.meta,
    palette: payload.palette,
  });
  return { images: saved.images, meta: result.meta };
}

async function runEdit(payload, onProgress, jobId) {
  const created = await editImage(payload, onProgress);
  const job = await pollJob(created.backgroundJobId, onProgress);
  const images = base64FromJson(job?.last_response);
  if (!images.length) throw new AppError(502, 'PixelLab returned no edited image.', 'pixellab_empty');

  if (images.length === 1) {
    const saved = await saveSingleImage({
      buffer: images[0],
      jobId,
      tool: 'edit',
      prompt: payload.description,
      meta: { provider: 'pixellab', model: 'edit-image-pixen' },
      palette: payload.palette,
    });
    return { images: saved.images, meta: { model: 'edit-image-pixen' } };
  }

  const saved = await saveFrameSet({
    buffers: images,
    jobId,
    tool: 'edit',
    prompt: payload.description,
    meta: { provider: 'pixellab', model: 'edit-image-pixen' },
    palette: payload.palette,
  });
  return { images: saved.images, meta: { model: 'edit-image-pixen', frames: saved.frames } };
}

/* ------------------------------------------------------------------ */
/* Synchronous utilities: reduce colors / remove background            */
/* ------------------------------------------------------------------ */

export async function runUtility(payload) {
  if (!payload.image) throw new AppError(400, 'An image is required.', 'image_required');
  const { buffer } = decodeDataUrl(payload.image);
  const info = await imageInfo(buffer);

  if (payload.operation === 'remove-background') {
    const result = await removeBackground({
      imageBase64: buffer.toString('base64'),
      width: info.width,
      height: info.height,
      backgroundRemovalTask: payload.backgroundRemovalTask,
      text: payload.text,
    });
    return finalizeUtility(result.buffer, result.meta, payload, 'remove-background');
  }

  if (payload.operation === 'reduce-colors') {
    const palette = getPalette(payload.palette);
    let output;
    let meta;
    if (palette.colors.length) {
      output = await quantize(buffer, { palette: palette.colors, dither: payload.dithering && payload.dithering !== 'none' });
      meta = { provider: 'local', model: 'reduce-colors' };
    } else if (payload.provider === 'pixellab') {
      const result = await pixellabReduceColors({
        imageBase64: buffer.toString('base64'),
        numColors: payload.numColors,
        dithering: payload.dithering,
      });
      output = result.buffer;
      meta = result.meta;
    } else {
      output = await reduceColors(buffer, payload.numColors, payload.dithering && payload.dithering !== 'none');
      meta = { provider: 'local', model: 'reduce-colors', colors: payload.numColors };
    }
    return finalizeUtility(output, meta, payload, 'reduce-colors');
  }

  throw new AppError(400, 'Unknown utility operation.', 'unknown_operation');
}

async function finalizeUtility(buffer, meta, payload, tool) {
  const id = randomUUID();
  const folder = `utilities/${id}`;
  const relativePath = `${folder}/image.png`;
  await writeOutput(relativePath, buffer);
  const info = await imageInfo(buffer);
  const url = `/outputs/${relativePath}`;

  await addGalleryItem({
    id,
    jobId: folder,
    file: relativePath,
    url,
    mode: tool,
    tool,
    prompt: tool === 'remove-background' ? 'Background removed' : 'Color reduced',
    provider: meta.provider,
    model: meta.model,
    width: info.width,
    height: info.height,
    size: Math.max(info.width, info.height),
    palette: payload.palette || 'none',
    seed: null,
    createdAt: new Date().toISOString(),
  });

  return { image: { url, width: info.width, height: info.height }, meta };
}
