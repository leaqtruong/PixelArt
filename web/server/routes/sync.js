import { Router } from 'express';
import { logAudit, requireAuth } from '../services/auth-service.js';
import * as sync from '../services/sync-service.js';

export const syncRouter = Router();

function fail(res, error, fallbackStatus = 400) {
  res.status(error.status || fallbackStatus).json({ error: { code: error.code || 'sync_error', message: error.message || 'Request failed' } });
}

syncRouter.use('/account', requireAuth);

syncRouter.get('/account/sync', async (req, res) => {
  try {
    res.json(await sync.getWebSyncOverview(req.user));
  } catch (error) {
    fail(res, error, 500);
  }
});

syncRouter.post('/account/pairing-code', async (req, res) => {
  try {
    const pairing = await sync.createPairingCode(req.user.id);
    await logAudit(req, 'account.pairing_code_created', 'device_pairing', null, { expiresInSeconds: pairing.expiresInSeconds });
    res.status(201).json(pairing);
  } catch (error) {
    fail(res, error, 500);
  }
});

syncRouter.delete('/account/devices/:id', async (req, res) => {
  try {
    const result = await sync.revokeDevice(req.user.id, req.params.id);
    await logAudit(req, 'account.device_revoked', 'device', req.params.id, {});
    res.json(result);
  } catch (error) {
    fail(res, error, error.status || 500);
  }
});

syncRouter.get('/account/sync/conversations/:id/messages', async (req, res) => {
  try {
    res.json(await sync.getConversationMessages(req.user.id, req.params.id));
  } catch (error) {
    fail(res, error, error.status || 500);
  }
});

syncRouter.post('/account/sync/conversations', async (req, res) => {
  try {
    const conversation = await sync.createConversation(req.user.id, req.body || {});
    res.status(201).json({ conversation });
  } catch (error) {
    fail(res, error, 500);
  }
});

syncRouter.post('/account/ai-credentials', async (req, res) => {
  try {
    const credential = await sync.saveProviderCredential(req.user.id, req.body || {});
    await logAudit(req, 'account.ai_credential_added', 'provider_credential', credential.id, { provider: credential.provider });
    res.status(201).json({ credential });
  } catch (error) {
    fail(res, error, 400);
  }
});
