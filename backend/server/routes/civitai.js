import { Router } from 'express';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import { searchCivitai } from '../services/civitai/client.js';
import { startCivitaiInstall } from '../services/civitai/install-service.js';
import {
  findInstalledByVersion,
  listInstalledModels,
  publicInstalledModel,
  removeInstalledModel,
} from '../services/civitai/registry.js';

export const civitaiRouter = Router();

const SORTS = ['Highest Rated', 'Most Downloaded', 'Newest'];

function positiveInt(value) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

civitaiRouter.get('/civitai/search', async (req, res, next) => {
  try {
    const query = String(req.query.query || '').slice(0, 300);
    const type = req.query.type === 'checkpoint' ? 'checkpoint' : 'lora';
    const sort = SORTS.includes(req.query.sort) ? req.query.sort : SORTS[0];
    const limit = positiveInt(req.query.limit) || 12;
    const cursor = req.query.cursor ? String(req.query.cursor).slice(0, 200) : null;
    const result = await searchCivitai({ query, type, sort, limit, cursor });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

civitaiRouter.get('/civitai/models', (_req, res) => {
  res.json({
    models: listInstalledModels().map(publicInstalledModel),
    tokenConfigured: Boolean(config.civitai.token),
  });
});

civitaiRouter.post('/civitai/install', (req, res, next) => {
  try {
    const body = req.body || {};
    const versionId = positiveInt(body.versionId);
    if (!versionId) throw new AppError(400, 'versionId is required.', 'invalid_request');
    if (findInstalledByVersion(versionId)) {
      throw new AppError(409, 'That model version is already installed.', 'already_installed');
    }
    const job = startCivitaiInstall({ versionId, modelId: positiveInt(body.modelId) });
    res.status(202).json({ jobId: job.id, status: job.status });
  } catch (error) {
    next(error);
  }
});

civitaiRouter.delete('/civitai/models/:id', async (req, res, next) => {
  try {
    const removed = await removeInstalledModel(req.params.id);
    if (!removed) throw new AppError(404, 'Installed model not found.', 'model_not_found');
    res.json({ ok: true, removed: publicInstalledModel(removed) });
  } catch (error) {
    next(error);
  }
});
