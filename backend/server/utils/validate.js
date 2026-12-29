import { AppError } from './errors.js';
import { config } from '../config.js';

export const PROVIDERS = ['pixellab', 'local'];

export function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeText(value, maxLength) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, maxLength);
}

function pixelSize(value, fallback) {
  const raw = clampInt(value, 16, config.limits.maxOutputPixels, fallback);
  return Math.min(config.limits.maxOutputPixels, Math.max(16, Math.round(raw / 4) * 4));
}

function optionalModelId(value) {
  if (value === '' || value === null || value === undefined) return null;
  return String(value).trim().slice(0, 80) || null;
}

export function validateGeneration(body) {
  const provider = PROVIDERS.includes(body.provider) ? body.provider : 'local';
  const prompt = normalizeText(body.prompt, config.limits.maxPromptLength);
  if (!prompt) throw new AppError(400, 'A prompt is required.', 'prompt_required');

  const kind = ['character', 'background', 'item', 'icon'].includes(body.kind) ? body.kind : 'character';
  const baseSize = clampInt(body.size, 16, config.limits.maxOutputPixels, 64);
  const width = pixelSize(body.width, baseSize);
  const height = pixelSize(body.height, baseSize);

  const seedRaw = body.seed;
  const seed = seedRaw === '' || seedRaw === null || seedRaw === undefined
    ? null
    : clampInt(seedRaw, 0, 2_147_483_647, null);

  const styleScale = clampNumber(body.styleScale ?? body.loraScale, 0, 2, 1.0);

  return {
    mode: kind,
    kind,
    provider,
    prompt,
    width,
    height,
    size: Math.max(width, height),
    negativePrompt: normalizeText(body.negativePrompt, 1000),
    palette: typeof body.palette === 'string' ? body.palette : 'none',
    dither: Boolean(body.dither),
    transparent: kind !== 'background' && Boolean(body.transparent),
    outline: optionalEnum(body.outline, ['single color black outline', 'single color outline', 'selective outline', 'lineless']),
    detail: optionalEnum(body.detail, ['low detail', 'medium detail', 'highly detailed']),
    view: optionalEnum(body.view, ['side', 'low top-down', 'high top-down']),
    direction: optionalEnum(body.direction, [
      'north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west',
    ]),
    seed,
    steps: clampInt(body.steps, 1, 60, 20),
    guidance: clampNumber(body.guidance, 1, 20, 6.5),
    count: clampInt(body.count, 1, 4, 1),
    quality: body.quality === 'pro' ? 'pro' : 'fast',
    styleScale,
    loraScale: styleScale,
    checkpointId: optionalModelId(body.checkpointId),
    civitaiLoraId: optionalModelId(body.civitaiLoraId),
    civitaiLoraScale: clampNumber(body.civitaiLoraScale, 0, 2, 0.8),
    applyTriggers: body.applyTriggers !== false,
  };
}

export function validateConversion(body) {
  const provider = body.provider === 'pixellab' ? 'pixellab' : 'local';
  const outputSize = clampInt(body.outputSize, 16, 512, 128);
  const rounded = Math.round(outputSize / 4) * 4;
  const image = String(body.image || '');
  if (!image.startsWith('data:image/')) throw new AppError(400, 'A PNG, JPEG or WebP image is required.', 'image_required');
  if (image.length > config.limits.maxUploadBytes * 1.4) throw new AppError(413, 'Image is too large.', 'image_too_large');

  return {
    mode: 'image',
    provider,
    image,
    outputSize: rounded,
    palette: typeof body.palette === 'string' ? body.palette : 'none',
    dither: Boolean(body.dither),
    fixer: Boolean(body.fixer),
    strength: clampInt(body.strength, 0, 999, 200),
    seed: body.seed === '' || body.seed === undefined ? null : clampInt(body.seed, 0, 2_147_483_647, null),
  };
}

function optionalEnum(value, allowed) {
  return allowed.includes(value) ? value : undefined;
}
