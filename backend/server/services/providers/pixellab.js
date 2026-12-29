import { config } from '../../config.js';
import { AppError } from '../../utils/errors.js';
import { fetchJson } from '../../utils/http.js';
import { decodeBase64 } from '../imaging/base64.js';

function authHeaders() {
  return {
    Authorization: `Bearer ${config.pixellab.token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

function describeError(status, json, text) {
  const detail = json?.detail ?? json?.error ?? json?.message;
  let message = '';
  if (typeof detail === 'string') message = detail;
  else if (Array.isArray(detail)) message = detail.map((item) => item?.msg || JSON.stringify(item)).join('; ');
  else if (detail) message = JSON.stringify(detail);
  else if (text) message = text.slice(0, 300);
  return `PixelLab error (${status})${message ? `: ${message}` : ''}`;
}

function ensureConfigured() {
  if (!config.pixellab.token) {
    throw new AppError(
      400,
      'This tool needs PixelLab. Add PIXELLAB_TOKEN to your .env file (get one at https://pixellab.ai/account).',
      'pixellab_not_configured',
    );
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(path, { method = 'GET', body, timeoutMs = 60000 } = {}) {
  ensureConfigured();
  const { response, json, text } = await fetchJson(
    `${config.pixellab.baseUrl}${path}`,
    {
      method,
      headers: authHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { timeoutMs },
  );
  if (!response.ok) {
    const status = response.status === 401 ? 401 : response.status === 402 ? 402 : 502;
    throw new AppError(status, describeError(response.status, json, text), 'pixellab_error');
  }
  return json;
}

export async function pollJob(jobId, onProgress) {
  const startedAt = Date.now();
  let status = 'processing';

  while (Date.now() - startedAt < config.pixellab.pollTimeoutMs) {
    await sleep(config.pixellab.pollIntervalMs);
    const json = await api(`/background-jobs/${jobId}`);
    status = json?.status || status;
    onProgress?.(`PixelLab job ${status}...`);

    if (status === 'completed') return json;
    if (status === 'failed') {
      const reason = json?.last_response?.detail || 'PixelLab job failed.';
      throw new AppError(502, String(reason), 'pixellab_job_failed');
    }
  }
  throw new AppError(504, 'PixelLab job timed out.', 'pixellab_timeout');
}

export function collectBase64(node, found = new Set()) {
  if (!node || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) collectBase64(item, found);
    return found;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'base64' && typeof value === 'string' && value.length > 32) found.add(value);
    else if (value && typeof value === 'object') collectBase64(value, found);
  }
  return found;
}

export function base64FromJson(node) {
  const found = [...collectBase64(node)];
  return found.map((value) => decodeBase64(value));
}

async function downloadImage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Download failed (${response.status})`);
    return Buffer.from(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function generatePixen(request, onProgress) {
  onProgress('Sending prompt to PixelLab Pixen...');
  const payload = {
    description: request.prompt,
    image_size: { width: request.width, height: request.height },
    no_background: request.transparent,
  };
  if (request.outline) payload.outline = request.outline;
  if (request.detail) payload.detail = request.detail;
  if (request.view) payload.view = request.view;
  if (request.direction) payload.direction = request.direction;
  if (request.seed !== null && request.seed !== undefined) payload.seed = request.seed;

  const json = await api('/create-image-pixen', { method: 'POST', body: payload, timeoutMs: 180000 });
  if (!json?.image?.base64) throw new AppError(502, 'PixelLab returned no image.', 'pixellab_empty');
  return {
    images: [decodeBase64(json.image.base64)],
    meta: { provider: 'pixellab', model: 'pixen', usage: json.usage ?? null, enhancedPrompt: json.enhanced_prompt ?? null },
  };
}

async function generatePro(request, onProgress) {
  onProgress('Submitting PixelLab Pro job...');
  const payload = {
    description: request.prompt,
    image_size: { width: request.width, height: request.height },
    no_background: request.transparent,
  };
  if (request.seed !== null && request.seed !== undefined) payload.seed = request.seed;

  const submit = await api('/generate-image-v2', { method: 'POST', body: payload });
  const jobId = submit?.background_job_id;
  if (!jobId) throw new AppError(502, 'PixelLab did not return a job id.', 'pixellab_no_job');

  const job = await pollJob(jobId, onProgress);
  const images = base64FromJson(job?.last_response);
  if (!images.length) throw new AppError(502, 'PixelLab job completed without images.', 'pixellab_empty');

  return {
    images: images.slice(0, 16),
    meta: { provider: 'pixellab', model: 'generate-image-v2', jobId, usage: job?.usage ?? null },
  };
}

export async function createCharacter(request, onProgress) {
  onProgress('Submitting character to PixelLab...');
  const payload = {
    description: request.description,
    image_size: { width: request.size, height: request.size },
    view: request.view,
    template_id: request.template,
    no_background: request.noBackground,
    outline: request.outline,
    detail: request.detail,
  };
  if (request.referenceImageBase64) {
    payload.reference_image = { base64: request.referenceImageBase64 };
    payload.n_directions = request.nDirections;
  }
  if (request.seed !== null && request.seed !== undefined) payload.seed = request.seed;

  const json = await api('/create-character-v3', { method: 'POST', body: payload, timeoutMs: 120000 });
  if (!json?.background_job_id || !json?.character_id) {
    throw new AppError(502, 'PixelLab did not return a character job.', 'pixellab_no_job');
  }
  return { backgroundJobId: json.background_job_id, characterId: json.character_id, usage: json.usage ?? null };
}

export async function getCharacter(characterId) {
  return api(`/characters/${encodeURIComponent(characterId)}`, { timeoutMs: 60000 });
}

export async function downloadCharacterRotations(characterId) {
  const detail = await getCharacter(characterId);
  const urls = detail?.rotation_urls || {};
  const order = ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'];
  const labels = order.filter((direction) => urls[direction]);
  const buffers = [];
  for (const direction of labels) {
    buffers.push(await downloadImage(urls[direction]));
  }
  return { buffers, labels, detail };
}

export async function animate(request, onProgress) {
  onProgress('Submitting animation to PixelLab...');
  const payload = {
    first_frame: { base64: request.imageBase64 },
    action: request.action,
    frame_count: request.frameCount,
    no_background: request.noBackground,
  };
  if (request.seed !== null && request.seed !== undefined) payload.seed = request.seed;

  const json = await api('/animate-with-text-v3', { method: 'POST', body: payload, timeoutMs: 120000 });
  if (!json?.background_job_id) throw new AppError(502, 'PixelLab did not return an animation job.', 'pixellab_no_job');
  return { backgroundJobId: json.background_job_id, usage: json.usage ?? null };
}

export async function createTileset(request, onProgress) {
  onProgress('Generating tileset with PixelLab...');
  const payload = {
    lower_description: request.lowerDescription,
    upper_description: request.upperDescription,
    transition_description: request.transitionDescription,
    tile_size: { width: request.tileSize, height: request.tileSize },
    mode: request.mode,
    transition_size: request.transitionSize,
    view: request.view,
  };
  if (request.shapeStyle) payload.shape_style = request.shapeStyle;
  if (request.seed !== null && request.seed !== undefined) payload.seed = request.seed;

  const json = await api('/create-tileset?layout=tileset15', { method: 'POST', body: payload, timeoutMs: 300000 });
  const sheet = json?.sheet?.image?.base64;
  const tile = json?.tileset?.tiles?.[0]?.image?.base64;
  const encoded = sheet || tile;
  if (!encoded) throw new AppError(502, 'PixelLab returned no tileset image.', 'pixellab_empty');

  return {
    buffer: decodeBase64(encoded),
    meta: {
      provider: 'pixellab',
      model: 'create-tileset',
      totalTiles: json?.tileset?.total_tiles ?? null,
      layout: json?.sheet?.layout ?? 'tileset15',
      usage: json?.usage ?? null,
    },
  };
}

export async function editImage(request, onProgress) {
  onProgress('Submitting edit to PixelLab...');
  const payload = {
    image: { base64: request.imageBase64 },
    description: request.description,
    no_background: request.noBackground,
  };
  if (request.width) payload.width = request.width;
  if (request.height) payload.height = request.height;
  if (request.seed !== null && request.seed !== undefined) payload.seed = request.seed;

  const json = await api('/edit-image-pixen', { method: 'POST', body: payload, timeoutMs: 120000 });
  if (!json?.background_job_id) throw new AppError(502, 'PixelLab did not return an edit job.', 'pixellab_no_job');
  return { backgroundJobId: json.background_job_id, usage: json.usage ?? null };
}

export async function removeBackground(request) {
  const json = await api('/remove-background', {
    method: 'POST',
    timeoutMs: 180000,
    body: {
      image: { base64: request.imageBase64 },
      image_size: { width: request.width, height: request.height },
      background_removal_task: request.backgroundRemovalTask,
      text: request.text || undefined,
    },
  });
  if (!json?.image?.base64) throw new AppError(502, 'PixelLab returned no image.', 'pixellab_empty');
  return { buffer: decodeBase64(json.image.base64), meta: { provider: 'pixellab', model: 'remove-background' } };
}

export async function reduceColors(request) {
  const json = await api('/reduce-colors', {
    method: 'POST',
    timeoutMs: 120000,
    body: {
      images: [{ base64: request.imageBase64 }],
      num_colors: request.numColors,
      dithering: request.dithering || 'none',
    },
  });
  const first = json?.images?.[0]?.base64;
  if (!first) throw new AppError(502, 'PixelLab returned no image.', 'pixellab_empty');
  return {
    buffer: decodeBase64(first),
    meta: { provider: 'pixellab', model: 'reduce-colors', colors: json?.n_colors ?? null },
  };
}

async function convert(request) {
  const json = await api('/image-to-pixelart', {
    method: 'POST',
    timeoutMs: 180000,
    body: {
      image: { base64: request.imageBase64 },
      image_size: { width: request.sourceWidth, height: request.sourceHeight },
      output_size: { width: request.outputSize, height: request.outputSize },
      fixer: request.fixer,
      init_image_strength: request.strength,
      seed: request.seed ?? undefined,
    },
  });
  if (!json?.image?.base64) throw new AppError(502, 'PixelLab returned no image.', 'pixellab_empty');
  return {
    buffer: decodeBase64(json.image.base64),
    meta: { provider: 'pixellab', model: 'image-to-pixelart', usage: json.usage ?? null },
  };
}

export const pixellabProvider = {
  id: 'pixellab',
  name: 'PixelLab (cloud)',

  async getStatus() {
    return {
      id: 'pixellab',
      name: 'PixelLab (cloud)',
      available: Boolean(config.pixellab.token),
      description: config.pixellab.token
        ? 'Connected to api.pixellab.ai v2.'
        : 'Add PIXELLAB_TOKEN to .env to enable.',
      models: [
        { id: 'pixen', name: 'Pixen', quality: 'fast', note: '16-768px, transparent background' },
        { id: 'pro', name: 'Generate v2 (Pro)', quality: 'pro', note: 'Highest quality, async job' },
        { id: 'character-v3', name: 'Character v3', quality: 'pro', note: '8-direction game characters' },
        { id: 'animate-v3', name: 'Animate v3', quality: 'pro', note: 'Text-driven sprite animation' },
        { id: 'tileset', name: 'Tileset', quality: 'pro', note: 'Connected Wang tilesets' },
      ],
    };
  },

  async generate(request, context) {
    ensureConfigured();
    if (request.quality === 'pro') return generatePro(request, context.onProgress);
    return generatePixen(request, context.onProgress);
  },

  convert,
  createCharacter,
  downloadCharacterRotations,
  animate,
  createTileset,
  editImage,
  removeBackground,
  reduceColors,
};
