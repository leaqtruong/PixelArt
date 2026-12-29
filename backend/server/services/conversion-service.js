import { randomUUID } from 'node:crypto';
import { getPalette } from './imaging/palettes.js';
import { pixelate, quantize, imageInfo } from './imaging/pixelate.js';
import { decodeDataUrl } from './imaging/base64.js';
import { pixellabProvider } from './providers/pixellab.js';
import { writeOutput } from './output-store.js';
import { addGalleryItem } from './gallery-store.js';
import { AppError } from '../utils/errors.js';

function outputDimensions(sourceWidth, sourceHeight, maxSide) {
  const scale = maxSide / Math.max(sourceWidth, sourceHeight);
  return {
    width: Math.max(16, Math.round(sourceWidth * scale)),
    height: Math.max(16, Math.round(sourceHeight * scale)),
  };
}

export async function convertImage(request) {
  const { buffer } = decodeDataUrl(request.image);
  const info = await imageInfo(buffer);
  if (!info.width || !info.height) throw new AppError(400, 'Could not read that image.', 'invalid_image');

  const dimensions = outputDimensions(info.width, info.height, request.outputSize);
  const palette = getPalette(request.palette);

  let output;
  let meta;

  if (request.provider === 'pixellab') {
    const result = await pixellabProvider.convert({
      imageBase64: buffer.toString('base64'),
      sourceWidth: info.width,
      sourceHeight: info.height,
      outputSize: request.outputSize,
      fixer: request.fixer,
      strength: request.strength,
      seed: request.seed,
    });
    output = result.buffer;
    meta = result.meta;
  } else {
    output = await pixelate(buffer, {
      width: dimensions.width,
      height: dimensions.height,
      palette: [],
      kernel: 'lanczos3',
    });
    meta = { provider: 'local', model: 'deterministic pixelation' };
  }

  if (palette.colors.length) {
    output = await quantize(output, { palette: palette.colors, dither: request.dither });
  }

  const savedInfo = await imageInfo(output);
  const folder = `conversions/${randomUUID()}`;
  const relativePath = `${folder}/image.png`;
  await writeOutput(relativePath, output);

  const url = `/outputs/${relativePath}`;
  await addGalleryItem({
    id: randomUUID(),
    jobId: folder,
    file: relativePath,
    url,
    mode: 'image',
    prompt: 'Image to pixel art',
    provider: request.provider,
    model: meta?.model || 'conversion',
    width: savedInfo.width,
    height: savedInfo.height,
    size: request.outputSize,
    palette: request.palette,
    seed: request.seed,
    createdAt: new Date().toISOString(),
  });

  return {
    image: { url, width: savedInfo.width, height: savedInfo.height },
    meta: { ...meta, source: { width: info.width, height: info.height } },
  };
}
