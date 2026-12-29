import { config } from '../../config.js';
import { AppError } from '../../utils/errors.js';
import { fetchJson } from '../../utils/http.js';
import { decodeBase64 } from '../imaging/base64.js';

let lastHealth = null;
let lastHealthAt = 0;

async function readHealth(force = false) {
  if (!force && lastHealth && Date.now() - lastHealthAt < 5000) return lastHealth;
  try {
    const { response, json } = await fetchJson(`${config.local.engineUrl}/health`, {}, { timeoutMs: 2000 });
    lastHealth = response.ok && json?.ok
      ? { available: true, info: json }
      : { available: false, reason: 'The PixelForge Engine responded but is not ready yet.' };
  } catch {
    lastHealth = {
      available: false,
      reason: 'The PixelForge Engine is not reachable yet.',
    };
  }
  lastHealthAt = Date.now();
  return lastHealth;
}

function describeFailure(error) {
  if (error instanceof AppError) return error.message;
  return error?.message || 'The PixelForge Engine could not finish the request.';
}

export const localProvider = {
  id: 'local',
  name: 'PixelForge Engine',

  async getStatus() {
    const health = await readHealth();
    const info = health.info || {};
    return {
      id: 'local',
      name: 'PixelForge Engine',
      available: health.available,
      description: health.available
        ? `${info.device || 'cpu'}${info.gpu ? ` · ${info.gpu}` : ''}${info.loaded ? ' · model loaded' : ' · loads on first run'}`
        : health.reason,
      models: [
        {
          id: 'pixel-art-xl',
          name: 'PixelForge pixel style',
          quality: 'engine',
          note: info.lcm ? 'SDXL + LCM-LoRA (8 steps)' : 'SDXL + LoRA',
        },
      ],
      engine: info,
    };
  },

  async generate(request, { onProgress }) {
    const health = await readHealth();
    if (!health.available) throw new AppError(503, health.reason, 'engine_unavailable');

    const label = [request.civitaiName, request.checkpointName].filter(Boolean).join(' + ');
    onProgress(`PixelForge Engine is generating ${request.kind || 'character'}${label ? ` (${label})` : ''}...`);
    const payload = {
      prompt: request.prompt,
      negative_prompt: request.negativePrompt || '3d render, photo, realistic, blurry, anti-aliasing',
      width: request.width,
      height: request.height,
      steps: request.steps,
      guidance: request.guidance,
      seed: request.seed,
      num_images: request.count,
      mode: request.kind || 'character',
      checkpoint_file: request.checkpointFile || null,
      lora_file: request.loraFile || null,
      style_lora_scale: request.styleScale,
      extra_lora_scale: request.civitaiLoraScale,
      quality: request.quality,
    };

    let result;
    try {
      result = await fetchJson(
        `${config.local.engineUrl}/generate`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
        { timeoutMs: config.local.generateTimeoutMs },
      );
    } catch (error) {
      throw new AppError(502, `Engine error: ${describeFailure(error)}`, 'engine_error');
    }

    if (!result.response.ok) {
      const detail = result.json?.detail || result.text || 'The engine returned an error.';
      throw new AppError(502, `Engine error: ${detail}`, 'engine_error');
    }
    const images = Array.isArray(result.json?.images) ? result.json.images : [];
    if (!images.length) throw new AppError(502, 'The engine returned no images.', 'engine_empty');

    const meta = { provider: 'local', ...(result.json.meta || {}) };
    if (request.checkpointName || request.civitaiName) {
      meta.model = [
        request.checkpointName || 'SDXL base',
        request.civitaiName,
        'pixel style',
      ].filter(Boolean).join(' + ');
    }

    return {
      images: images.map((image) => decodeBase64(image.base64)),
      meta,
    };
  },
};

export async function warmLocalStatus() {
  await readHealth(true);
}
