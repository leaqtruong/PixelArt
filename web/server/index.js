import { config } from './config.js';
import { createApp } from './app.js';
import { createLogger } from './logger.js';
import { initGallery } from './services/gallery-store.js';
import { ensureOutputsDir } from './services/output-store.js';
import { warmLocalStatus } from './services/providers/local.js';
import { initCivitaiRegistry } from './services/civitai/registry.js';
import { closeDb, dbInfo, DEMO_CREDENTIALS, getDb } from './db/index.js';

const log = createLogger('server');

async function boot() {
  await ensureOutputsDir();
  await initGallery();
  await initCivitaiRegistry();
  await getDb();
  const info = await dbInfo();
  warmLocalStatus().catch(() => undefined);

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    log.info(`PixelForge running at http://${config.host}:${config.port}`);
    log.info(`Database: ${info.engine} - ${info.totalTables} tables, ${info.foreignKeys} foreign keys across ${info.schemas.length} schemas`);
    log.info(`Admin login: ${DEMO_CREDENTIALS.admin.email} (change ADMIN_PASSWORD in production)`);
    log.info(`PixelLab token: ${config.pixellab.token ? 'configured' : 'not configured'}`);
    log.info(`Engine endpoint: ${config.local.engineUrl}`);
  });

  const shutdown = async () => {
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

boot().catch((error) => {
  log.error('Failed to start server', error);
  process.exitCode = 1;
});
