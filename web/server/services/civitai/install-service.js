import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { MODELS_DIR, config } from '../../config.js';
import { AppError } from '../../utils/errors.js';
import { createLogger } from '../../logger.js';
import * as jobStore from '../job-store.js';
import {
  getCivitaiVersion,
  isSdxlBaseModel,
  normalizeCivitaiType,
  stripHtml,
} from './client.js';
import { addInstalledModel, findInstalledByVersion, publicInstalledModel } from './registry.js';

const log = createLogger('civitai');

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function safeFileName(name) {
  const base = path.basename(String(name || 'model.safetensors')).replace(/[^\w.\-() ]+/g, '_').slice(0, 120);
  return /\.safetensors$/i.test(base) ? base : `${base}.safetensors`;
}

function pickDownloadFile(files) {
  const candidates = (Array.isArray(files) ? files : []).filter((file) => (
    file?.downloadUrl
    && /\.safetensors$/i.test(String(file.name || ''))
    && (!file.type || String(file.type).toLowerCase() === 'model')
  ));
  if (!candidates.length) return null;
  return candidates.find((file) => file.primary) || candidates[0];
}

function pickPreview(version) {
  const images = Array.isArray(version?.images) ? version.images : [];
  const safe = images.find((image) => typeof image?.url === 'string' && (image.nsfwLevel ?? 0) <= 2);
  return safe?.url || images.find((image) => typeof image?.url === 'string')?.url || null;
}

async function downloadToFile({ url, destPath, onProgress }) {
  const controller = new AbortController();
  const requestHeaders = { 'User-Agent': 'PixelForge/1.0 (pixel art studio)' };
  if (config.civitai.token) requestHeaders.Authorization = `Bearer ${config.civitai.token}`;

  let response;
  try {
    response = await fetch(url, { headers: requestHeaders, redirect: 'follow', signal: controller.signal });
  } catch (error) {
    throw new AppError(502, `Civitai download failed: ${error.message}`, 'civitai_download_failed');
  }
  if (!response.ok || !response.body) {
    throw new AppError(502, `Civitai download failed (${response.status}).`, 'civitai_download_failed');
  }

  const total = Number(response.headers.get('content-length')) || 0;
  if (total && total > config.civitai.maxDownloadBytes) {
    throw new AppError(413, `Model file is too large (${formatBytes(total)}).`, 'civitai_too_large');
  }

  const partPath = `${destPath}.part`;
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  const handle = await fs.open(partPath, 'w');
  const stream = Readable.fromWeb(response.body);
  let received = 0;
  let lastEmit = 0;

  try {
    for await (const chunk of stream) {
      received += chunk.length;
      if (received > config.civitai.maxDownloadBytes) {
        throw new AppError(413, 'Model file exceeds the configured download limit.', 'civitai_too_large');
      }
      await handle.write(chunk);
      const now = Date.now();
      if (onProgress && now - lastEmit > 1500) {
        lastEmit = now;
        onProgress(received, total);
      }
    }
  } catch (error) {
    await handle.close().catch(() => undefined);
    await fs.rm(partPath, { force: true }).catch(() => undefined);
    if (error instanceof AppError) throw error;
    throw new AppError(502, `Download interrupted: ${error.message}`, 'civitai_download_failed');
  }

  await handle.close();
  await fs.rename(partPath, destPath);
  return received;
}

async function runInstall(jobId, { versionId }) {
  const progress = (message) => jobStore.addProgress(jobId, message);
  jobStore.updateJob(jobId, { status: 'running' });

  try {
    progress('Fetching model details from Civitai...');
    const version = await getCivitaiVersion(versionId);

    const type = normalizeCivitaiType(version.model?.type);
    if (!type) {
      throw new AppError(400, 'Only Civitai checkpoints and LoRAs are supported.', 'civitai_unsupported_type');
    }
    if (version.model?.nsfw === true || version.nsfwLevel > 2) {
      throw new AppError(400, 'This Civitai model is marked mature/NSFW and is blocked by default.', 'civitai_nsfw');
    }
    if (!isSdxlBaseModel(version.baseModel)) {
      throw new AppError(
        400,
        `"${version.baseModel || 'Unknown'}" is not SDXL-compatible. This studio uses SDXL models only.`,
        'civitai_incompatible',
      );
    }

    const file = pickDownloadFile(version.files);
    if (!file) {
      throw new AppError(400, 'No safetensors model file is available for this version.', 'civitai_no_file');
    }

    const estimatedBytes = Math.round((Number(file.sizeKB) || 0) * 1024);
    if (estimatedBytes > config.civitai.maxDownloadBytes) {
      throw new AppError(413, `Model file is too large (${formatBytes(estimatedBytes)}).`, 'civitai_too_large');
    }

    const modelName = version.model?.name || `Model ${version.modelId}`;
    const relativePath = `${type}-${version.id}-${safeFileName(file.name)}`;
    const destPath = path.join(MODELS_DIR, relativePath);

    if (findInstalledByVersion(version.id)) {
      throw new AppError(409, 'That model version is already installed.', 'already_installed');
    }

    progress(`Downloading ${modelName} (${formatBytes(estimatedBytes)})...`);
    const received = await downloadToFile({
      url: file.downloadUrl,
      destPath,
      onProgress: (bytes, total) => {
        const pct = total ? ` (${Math.min(100, Math.round((bytes / total) * 100))}%)` : '';
        progress(`Downloading ${modelName} ${formatBytes(bytes)}${total ? ` / ${formatBytes(total)}` : ''}${pct}`);
      },
    });

    const entry = await addInstalledModel({
      civitaiModelId: version.modelId ?? null,
      versionId: version.id,
      name: modelName,
      versionName: version.name || '',
      type,
      baseModel: version.baseModel || '',
      trainedWords: Array.isArray(version.trainedWords)
        ? version.trainedWords.map((word) => String(word).trim()).filter(Boolean)
        : [],
      fileName: file.name,
      relativePath,
      sizeBytes: received,
      previewUrl: pickPreview(version),
      creator: version.model?.creator?.username || null,
      description: stripHtml(version.description || version.model?.description || '').slice(0, 400),
      civitaiUrl: `https://civitai.com/models/${version.modelId}?modelVersionId=${version.id}`,
    });

    jobStore.updateJob(jobId, {
      status: 'completed',
      images: [],
      meta: { provider: 'civitai', model: publicInstalledModel(entry), kind: 'civitai-install' },
    });
    log.info(`Installed ${type} ${modelName} (${version.name || version.id}) -> ${relativePath}`);
  } catch (error) {
    log.warn(`Install failed for version ${versionId}: ${error.message}`);
    jobStore.updateJob(jobId, {
      status: 'failed',
      error: { code: error.code || 'civitai_install_failed', message: error.message },
    });
  }
}

export function startCivitaiInstall({ versionId }) {
  const job = jobStore.createJob({
    mode: 'civitai-install',
    provider: 'civitai',
    prompt: `Install Civitai model version ${versionId}`,
  });
  runInstall(job.id, { versionId }).catch((error) => {
    log.error(`Unhandled install failure for ${job.id}`, error);
    jobStore.updateJob(job.id, {
      status: 'failed',
      error: { code: 'internal_error', message: 'Install failed unexpectedly.' },
    });
  });
  return job;
}
