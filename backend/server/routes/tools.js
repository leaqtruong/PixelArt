import { Router } from 'express';
import { startToolJob, runUtility } from '../services/tools-service.js';
import { decodeDataUrl } from '../services/imaging/base64.js';
import { AppError } from '../utils/errors.js';
import { clampInt, clampNumber, normalizeText } from '../utils/validate.js';
import { config } from '../config.js';

export const toolsRouter = Router();

function requireUser(req) {
  if (!req.user) throw new AppError(401, 'Sign in or create a free account to use PixelLab Cloud tools.', 'auth_required');
}

function requirePixelLab() {
  if (!config.pixellab.token) {
    throw new AppError(503, 'PixelLab Cloud needs a token. Add PIXELLAB_TOKEN to .env and restart the studio.', 'pixellab_not_configured');
  }
}

function requireText(value, label, max = 2000) {
  const text = normalizeText(value, max);
  if (!text) throw new AppError(400, `${label} is required.`, 'field_required');
  return text;
}

function optionalBase64(dataUrl) {
  if (!dataUrl) return null;
  return decodeDataUrl(dataUrl).buffer.toString('base64');
}

function optionalSeed(value) {
  if (value === '' || value === null || value === undefined) return null;
  return clampInt(value, 0, 2_147_483_647, null);
}

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

toolsRouter.post('/tools/character', (req, res) => {
  requireUser(req);
  requirePixelLab();
  const body = req.body || {};
  const payload = {
    description: requireText(body.description, 'Character description'),
    size: clampInt(body.size, 32, 256, 64),
    view: pick(body.view, ['low top-down', 'high top-down', 'side'], 'low top-down'),
    template: pick(body.template, ['mannequin', 'bear', 'cat', 'dog', 'horse', 'lion', 'custom'], 'mannequin'),
    nDirections: pick(Number(body.nDirections), [4, 8], 8),
    noBackground: body.noBackground !== false,
    outline: pick(body.outline, ['single color black outline', 'single color outline', 'selective outline', 'lineless'], 'single color black outline'),
    detail: pick(body.detail, ['low detail', 'medium detail', 'highly detailed'], 'medium detail'),
    referenceImageBase64: optionalBase64(body.referenceImage),
    seed: optionalSeed(body.seed),
  };
  const job = startToolJob('character', payload);
  res.status(202).json({ jobId: job.id, status: job.status });
});

toolsRouter.post('/tools/animate', (req, res) => {
  requireUser(req);
  requirePixelLab();
  const body = req.body || {};
  if (!body.image) throw new AppError(400, 'A first frame image is required.', 'image_required');
  const { buffer } = decodeDataUrl(body.image);
  let frameCount = clampInt(body.frameCount, 4, 16, 8);
  if (frameCount % 2 !== 0) frameCount += 1;

  const payload = {
    imageBase64: buffer.toString('base64'),
    action: requireText(body.action, 'Action description', 1000),
    frameCount: Math.min(16, frameCount),
    noBackground: body.noBackground !== false,
    seed: optionalSeed(body.seed),
  };
  const job = startToolJob('animate', payload);
  res.status(202).json({ jobId: job.id, status: job.status });
});

toolsRouter.post('/tools/tileset', (req, res) => {
  requireUser(req);
  requirePixelLab();
  const body = req.body || {};
  const payload = {
    lowerDescription: requireText(body.lowerDescription, 'Lower terrain description', 1000),
    upperDescription: requireText(body.upperDescription, 'Upper terrain description', 1000),
    transitionDescription: normalizeText(body.transitionDescription, 1000),
    tileSize: pick(Number(body.tileSize), [16, 24, 32, 64], 16),
    mode: pick(body.mode, ['standard', 'pro'], 'standard'),
    transitionSize: clampNumber(body.transitionSize, 0, 1, 0),
    shapeStyle: pick(body.shapeStyle, ['round', 'square'], 'round'),
    view: pick(body.view, ['high top-down', 'low top-down', 'side'], 'high top-down'),
    seed: optionalSeed(body.seed),
  };
  if (payload.mode === 'pro' && !body.shapeStyle) delete payload.shapeStyle;
  const job = startToolJob('tileset', payload);
  res.status(202).json({ jobId: job.id, status: job.status });
});

toolsRouter.post('/tools/edit', (req, res) => {
  requireUser(req);
  requirePixelLab();
  const body = req.body || {};
  if (!body.image) throw new AppError(400, 'An image to edit is required.', 'image_required');
  const { buffer } = decodeDataUrl(body.image);
  const payload = {
    imageBase64: buffer.toString('base64'),
    description: requireText(body.description, 'Edit description', 500),
    width: body.width ? clampInt(body.width, 16, 256, 64) : null,
    height: body.height ? clampInt(body.height, 16, 256, 64) : null,
    noBackground: body.noBackground !== false,
    seed: optionalSeed(body.seed),
  };
  const job = startToolJob('edit', payload);
  res.status(202).json({ jobId: job.id, status: job.status });
});

toolsRouter.post('/tools/utility', async (req, res, next) => {
  try {
    const body = req.body || {};
    const payload = {
      operation: pick(body.operation, ['reduce-colors', 'remove-background'], 'reduce-colors'),
      image: body.image,
      provider: pick(body.provider, ['local', 'pixellab'], 'local'),
      palette: typeof body.palette === 'string' ? body.palette : 'none',
      numColors: clampInt(body.numColors, 2, 256, 16),
      dithering: pick(body.dithering, ['none', '2x2', '4x4', '8x8'], 'none'),
      backgroundRemovalTask: pick(body.backgroundRemovalTask, ['remove_simple_background', 'remove_complex_background'], 'remove_simple_background'),
      text: normalizeText(body.text, 500),
    };
    if (payload.provider === 'pixellab') {
      requireUser(req);
      requirePixelLab();
    }
    const result = await runUtility(payload);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

toolsRouter.post('/tools/reduce-colors', async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await runUtility({ ...body, operation: 'reduce-colors' });
    res.json(result);
  } catch (error) {
    next(error);
  }
});
