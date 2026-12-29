import { Router } from 'express';
import { getProviderStatuses } from '../services/providers/index.js';
import { listPalettes } from '../services/imaging/palettes.js';
import { config } from '../config.js';

export const modelsRouter = Router();

function pickDefault(providers) {
  const byId = Object.fromEntries(providers.map((provider) => [provider.id, provider]));
  if (config.defaultProvider && byId[config.defaultProvider]) return config.defaultProvider;
  for (const id of ['local', 'pixellab']) {
    if (byId[id]?.available) return id;
  }
  return 'local';
}

modelsRouter.get('/models', async (_req, res) => {
  const providers = await getProviderStatuses();
  res.json({ providers, defaultProvider: pickDefault(providers) });
});

modelsRouter.get('/palettes', (_req, res) => {
  res.json({ palettes: listPalettes() });
});
