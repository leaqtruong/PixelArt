import { randomUUID } from 'node:crypto';
import { getProvider } from './providers/index.js';
import { getPalette } from './imaging/palettes.js';
import { quantize, imageInfo, removeFlatBackground } from './imaging/pixelate.js';
import { writeOutput } from './output-store.js';
import * as jobStore from './job-store.js';
import { addGalleryItem } from './gallery-store.js';
import { applyGenerationMode } from './generation-modes.js';
import { getInstalledModel } from './civitai/registry.js';
import { getDb } from '../db/index.js';
import { createLogger } from '../logger.js';
import { assertCanGenerate, refundCredit, reserveCredit } from './billing-service.js';

const log = createLogger('generation');

export async function startGeneration(request) {
  const plan = await assertCanGenerate(request.user, request);
  const job = jobStore.createJob({
    mode: request.kind,
    kind: request.kind,
    provider: request.provider,
    prompt: request.prompt,
    width: request.width,
    height: request.height,
    palette: request.palette,
  });

  try {
    const reserved = await reserveCredit(request.userId, job.id, `${request.kind} generation (${plan.name})`);
    request.creditReserved = true;
    request.creditBalance = reserved.balance;
    job.creditBalance = reserved.balance;
  } catch (error) {
    jobStore.updateJob(job.id, {
      status: 'failed',
      error: { code: error.code || 'insufficient_credits', message: error.message },
    });
    throw error;
  }

  recordGenerationQueued(job, request).catch(() => undefined);

  runGeneration(job.id, request).catch((error) => {
    log.error(`Unhandled generation failure for ${job.id}`, error);
    jobStore.updateJob(job.id, {
      status: 'failed',
      error: { code: 'internal_error', message: 'Generation failed unexpectedly.' },
    });
  });

  return job;
}

function resolveInstalledModels(request) {
  const effective = { ...request };

  if (request.checkpointId) {
    const model = getInstalledModel(request.checkpointId);
    if (!model || model.type !== 'checkpoint') {
      throw new Error('The selected Civitai checkpoint is not installed anymore.');
    }
    effective.checkpointFile = model.relativePath;
    effective.checkpointName = [model.name, model.versionName].filter(Boolean).join(' ');
  }

  if (request.civitaiLoraId) {
    const model = getInstalledModel(request.civitaiLoraId);
    if (!model || model.type !== 'lora') {
      throw new Error('The selected Civitai LoRA is not installed anymore.');
    }
    effective.loraFile = model.relativePath;
    effective.civitaiName = [model.name, model.versionName].filter(Boolean).join(' ');
    effective.civitaiTriggers = Array.isArray(model.trainedWords) ? model.trainedWords : [];
  }

  return effective;
}

async function runGeneration(jobId, request) {
  const provider = getProvider(request.provider);
  const palette = getPalette(request.palette);
  const onProgress = (message) => jobStore.addProgress(jobId, message);

  jobStore.updateJob(jobId, { status: 'running' });
  const startedAt = Date.now();
  onProgress(`Using ${provider.name} in ${request.kind} mode.`);

  try {
    const effective = applyGenerationMode(resolveInstalledModels(request));
    const result = await provider.generate(
      { ...effective, paletteColors: palette.colors },
      { onProgress },
    );

    if (!Array.isArray(result.images) || result.images.length === 0) {
      throw new Error('Provider returned no images.');
    }

    const images = [];
    for (let index = 0; index < result.images.length; index += 1) {
      let buffer = result.images[index];
      if (effective.transparent && request.kind !== 'background' && request.provider === 'local') {
        onProgress('Removing background...');
        buffer = await removeFlatBackground(buffer);
      }
      if (palette.colors.length) {
        onProgress('Applying palette...');
        buffer = await quantize(buffer, { palette: palette.colors, dither: request.dither });
      }
      const info = await imageInfo(buffer);
      const filename = `${String(index).padStart(2, '0')}.png`;
      const relativePath = `${jobId}/${filename}`;
      await writeOutput(relativePath, buffer);

      const image = { url: `/outputs/${relativePath}`, width: info.width, height: info.height };
      images.push(image);

      await addGalleryItem({
        id: randomUUID(),
        jobId,
        userId: request.userId || null,
        file: relativePath,
        url: image.url,
        mode: request.kind,
        kind: request.kind,
        prompt: request.prompt,
        provider: request.provider,
        model: result.meta?.model || provider.name,
        width: info.width,
        height: info.height,
        size: request.size,
        palette: request.palette,
        seed: request.seed,
        createdAt: new Date().toISOString(),
      });
    }

    jobStore.updateJob(jobId, { status: 'completed', images, meta: result.meta || null });
    log.info(`Job ${jobId} completed (${request.kind}, ${images.length} image${images.length === 1 ? '' : 's'}).`);
    recordGenerationCompleted(jobId, request, images, result.meta || null, Date.now() - startedAt).catch(() => undefined);
  } catch (error) {
    log.warn(`Job ${jobId} failed: ${error.message}`);
    jobStore.updateJob(jobId, {
      status: 'failed',
      error: { code: error.code || 'generation_failed', message: error.message },
    });
    recordGenerationFailed(jobId, request, error, Date.now() - startedAt).catch(() => undefined);
  }
}

async function recordGenerationQueued(job, request) {
  const db = await getDb();
  await db.query(
    `INSERT INTO studio.generations
      (id, user_id, kind, provider, prompt, negative_prompt, width, height, steps, guidance, style_scale, palette, seed, status, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'queued',now())
     ON CONFLICT (id) DO NOTHING`,
    [job.id, request.userId || null, request.kind, request.provider || null, request.prompt, request.negativePrompt || null,
      request.width, request.height, request.steps, request.guidance, request.styleScale, request.palette || null, request.seed],
  );
}

async function recordGenerationCompleted(jobId, request, images, meta, durationMs) {
  const db = await getDb();
  const model = meta?.model || request.provider || null;
  let assetId = null;
  const first = images[0];
  if (first) {
    const inserted = await db.query(
      `INSERT INTO studio.assets (user_id, name, kind, file_url, width, height, prompt, negative_prompt, model, provider)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [request.userId || null, (request.prompt || 'Untitled asset').slice(0, 80), request.kind, first.url, first.width, first.height,
        request.prompt, request.negativePrompt || null, model, request.provider || null],
    );
    assetId = inserted.rows[0]?.id || null;
  }
  await db.query(
    `UPDATE studio.generations
     SET status = 'completed', model = $2, asset_id = $3, duration_ms = $4, meta = $5::jsonb, completed_at = now()
     WHERE id = $1`,
    [jobId, model, assetId, durationMs, JSON.stringify(meta || {})],
  );
  if (request.userId) {
    await db.query(
      `INSERT INTO billing.usage_events (user_id, event_type, quantity, reference_type, reference_id)
       VALUES ($1, 'generation', 1, 'generation', $2)`,
      [request.userId, jobId],
    );
    await db.query(
      `INSERT INTO analytics.events (user_id, name, properties) VALUES ($1, 'generation_completed', $2::jsonb)`,
      [request.userId, JSON.stringify({ kind: request.kind, provider: request.provider || null })],
    );
  }
}

async function recordGenerationFailed(jobId, request, error, durationMs) {
  const db = await getDb();
  if (request.userId && request.creditReserved) {
    try {
      await refundCredit(request.userId, jobId, 'Generation failed, credit refunded');
    } catch (refundError) {
      log.error(`Credit refund failed for job ${jobId}`, refundError);
    }
  }
  await db.query(
    `UPDATE studio.generations SET status = 'failed', error_message = $2, duration_ms = $3, completed_at = now() WHERE id = $1`,
    [jobId, String(error?.message || 'Generation failed').slice(0, 500), durationMs],
  );
  await db.query(
    `INSERT INTO analytics.error_logs (level, message, path) VALUES ('error', $1, '/api/generate')`,
    [String(error?.message || 'Generation failed').slice(0, 500)],
  );
}
