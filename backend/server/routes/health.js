import { Router } from 'express';
import { getProviderStatuses } from '../services/providers/index.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  const providers = await getProviderStatuses();
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    providers: Object.fromEntries(providers.map((provider) => [provider.id, provider.available])),
  });
});
