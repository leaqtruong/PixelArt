import { Router } from 'express';
import { logAudit, requireAuth } from '../services/auth-service.js';
import * as sync from '../services/sync-service.js';

export const clientRouter = Router();

function fail(res, error, fallbackStatus = 400) {
  const status = error.status || fallbackStatus;
  res.status(status).json({ error: { code: error.code || 'client_error', message: error.message || 'Request failed' } });
}

clientRouter.post('/client/login', async (req, res) => {
  try {
    const { email, password, deviceName, platform } = req.body || {};
    if (!email || !password) return fail(res, Object.assign(new Error('Email and password are required.'), { status: 400 }));
    const result = await sync.loginForDevice({ email, password, deviceName, platform }, req);
    req.user = result.user;
    await logAudit(req, 'client.device_login', 'device', result.device.id, { platform: result.device.platform, deviceName: result.device.deviceName });
    res.json({ ...result, account: await sync.getAccountSnapshot(result.user.id) });
  } catch (error) {
    fail(res, error, 401);
  }
});

clientRouter.post('/client/pair', async (req, res) => {
  try {
    const { code, deviceName, platform } = req.body || {};
    const result = await sync.redeemPairingCode({ code, deviceName, platform }, req);
    req.user = result.user;
    await logAudit(req, 'client.device_paired', 'device', result.device.id, { platform: result.device.platform, deviceName: result.device.deviceName });
    res.json({ ...result, account: await sync.getAccountSnapshot(result.user.id) });
  } catch (error) {
    fail(res, error, 400);
  }
});

clientRouter.use('/client', requireAuth);

clientRouter.get('/client/bootstrap', async (req, res) => {
  try {
    if (req.apiKey?.id) await sync.touchDevice(req.user.id, req.apiKey.id, { client: 'pixelforge-desktop' });
    res.json(await sync.getClientBootstrap(req.user));
  } catch (error) {
    fail(res, error, 500);
  }
});

clientRouter.post('/client/heartbeat', async (req, res) => {
  try {
    const device = req.apiKey?.id ? await sync.touchDevice(req.user.id, req.apiKey.id, req.body?.syncState || {}) : null;
    res.json({ ok: true, device, syncedAt: new Date().toISOString() });
  } catch (error) {
    fail(res, error, 500);
  }
});

clientRouter.get('/client/conversations', async (req, res) => {
  try {
    res.json({ conversations: await sync.getConversations(req.user.id) });
  } catch (error) {
    fail(res, error, 500);
  }
});

clientRouter.post('/client/conversations', async (req, res) => {
  try {
    const conversation = await sync.createConversation(req.user.id, req.body || {});
    res.status(201).json({ conversation });
  } catch (error) {
    fail(res, error, 500);
  }
});

clientRouter.get('/client/conversations/:id/messages', async (req, res) => {
  try {
    res.json(await sync.getConversationMessages(req.user.id, req.params.id));
  } catch (error) {
    fail(res, error, 404);
  }
});

clientRouter.post('/client/conversations/:id/messages', async (req, res) => {
  try {
    const message = await sync.addConversationMessage(req.user.id, req.params.id, req.body || {});
    res.status(201).json({ message });
  } catch (error) {
    fail(res, error, 400);
  }
});

clientRouter.patch('/client/conversations/:id', async (req, res) => {
  try {
    res.json({ conversation: await sync.updateConversation(req.user.id, req.params.id, req.body || {}) });
  } catch (error) {
    fail(res, error, 400);
  }
});

clientRouter.delete('/client/conversations/:id', async (req, res) => {
  try {
    res.json(await sync.deleteConversation(req.user.id, req.params.id));
  } catch (error) {
    fail(res, error, 400);
  }
});

clientRouter.get('/client/workspaces', async (req, res) => {
  try {
    res.json({ workspaces: await sync.getWorkspaces(req.user.id) });
  } catch (error) {
    fail(res, error, 500);
  }
});

clientRouter.post('/client/workspaces', async (req, res) => {
  try {
    res.status(201).json({ workspace: await sync.createWorkspace(req.user.id, req.body || {}) });
  } catch (error) {
    fail(res, error, 400);
  }
});

clientRouter.get('/client/credentials', async (req, res) => {
  try {
    const credentials = await sync.getProviderCredentials(req.user.id, { decrypt: true });
    res.json({ credentials: credentials.map((c) => ({ ...c, providerId: undefined, encryptedKey: undefined, keyHash: undefined })) });
  } catch (error) {
    fail(res, error, 500);
  }
});

clientRouter.post('/client/credentials', async (req, res) => {
  try {
    const credential = await sync.saveProviderCredential(req.user.id, req.body || {});
    await logAudit(req, 'client.credential_pushed', 'provider_credential', credential.id, { provider: credential.provider });
    res.status(201).json({ credential });
  } catch (error) {
    fail(res, error, 400);
  }
});
