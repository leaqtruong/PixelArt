import { Router } from 'express';
import { getProviderStatuses } from '../services/providers/index.js';
import { dbInfo } from '../db/index.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  let providers = [];
  try {
    providers = await getProviderStatuses();
  } catch {
    providers = [];
  }

  let database;
  try {
    const info = await dbInfo();
    database = { engine: info.engine, tables: info.totalTables, foreignKeys: info.foreignKeys };
  } catch (error) {
    database = { engine: 'unavailable', error: error.message };
  }

  res.status(database.engine === 'unavailable' ? 503 : 200).json({
    ok: database.engine !== 'unavailable',
    uptime: Math.round(process.uptime()),
    providers: Object.fromEntries(providers.map((provider) => [provider.id, provider.available])),
    database,
  });
});
