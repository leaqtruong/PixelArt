import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, '../..');
export const FRONTEND_DIR = path.resolve(here, '..', 'frontend');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const OUTPUTS_DIR = path.join(DATA_DIR, 'outputs');
export const MODELS_DIR = path.join(DATA_DIR, 'models');
export const CIVITAI_REGISTRY_FILE = path.join(MODELS_DIR, 'installed.json');
export const GALLERY_FILE = path.join(DATA_DIR, 'gallery.json');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: int(process.env.PORT, 4310),
  defaultProvider: (process.env.DEFAULT_PROVIDER || '').trim(),

  pixellab: {
    token: (process.env.PIXELLAB_TOKEN || '').trim(),
    baseUrl: (process.env.PIXELLAB_BASE_URL || 'https://api.pixellab.ai/v2').replace(/\/+$/, ''),
    pollIntervalMs: int(process.env.PIXELLAB_POLL_MS, 4000),
    pollTimeoutMs: int(process.env.PIXELLAB_POLL_TIMEOUT_MS, 300000),
  },

  local: {
    engineUrl: (process.env.LOCAL_ENGINE_URL || 'http://127.0.0.1:8310').replace(/\/+$/, ''),
    generateTimeoutMs: int(process.env.LOCAL_TIMEOUT_MS, 600000),
  },

  civitai: {
    baseUrl: (process.env.CIVITAI_BASE_URL || 'https://civitai.com/api/v1').replace(/\/+$/, ''),
    token: (process.env.CIVITAI_TOKEN || '').trim(),
    maxDownloadBytes: int(process.env.CIVITAI_MAX_DOWNLOAD_MB, 12288) * 1024 * 1024,
    timeoutMs: int(process.env.CIVITAI_TIMEOUT_MS, 30000),
  },

  limits: {
    maxPromptLength: 2000,
    maxUploadBytes: 25 * 1024 * 1024,
    maxOutputPixels: 512,
    maxGalleryItems: 300,
  },
};
