import crypto from 'node:crypto';
import { and, count, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { getOrm, schema } from '../db/drizzle.js';
import { authenticateUser, issueApiKey } from './auth-service.js';
import { decryptSecret, encryptSecret } from './crypto-box.js';
import { sha256 } from './password.js';

const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function pairingCode() {
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i += 1) raw += PAIR_ALPHABET[bytes[i] % PAIR_ALPHABET.length];
  return `PF-${raw.slice(0, 4)}-${raw.slice(4)}`;
}

function iso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeDevice(row) {
  return {
    id: Number(row.id),
    deviceName: row.deviceName || 'Windows PC',
    platform: row.platform || 'windows',
    apiKeyId: row.apiKeyId ? Number(row.apiKeyId) : null,
    lastIp: row.lastIp || null,
    lastSeenAt: iso(row.lastSeenAt),
    syncState: row.syncState || {},
    createdAt: iso(row.createdAt),
  };
}

function normalizeConversation(row, messageCount = 0, lastMessage = null) {
  return {
    id: Number(row.id),
    title: row.title || 'Untitled chat',
    providerId: row.providerId ? Number(row.providerId) : null,
    modelId: row.modelId ? Number(row.modelId) : null,
    workspaceId: row.workspaceId ? Number(row.workspaceId) : null,
    systemPrompt: row.systemPrompt || '',
    archivedAt: iso(row.archivedAt),
    messageCount: Number(messageCount || 0),
    lastMessage,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function normalizeMessage(row) {
  return {
    id: Number(row.id),
    role: row.role,
    content: row.content || '',
    tokenCount: row.tokenCount === null || row.tokenCount === undefined ? null : Number(row.tokenCount),
    modelKey: row.modelKey || null,
    createdAt: iso(row.createdAt),
  };
}

function normalizeWorkspace(row) {
  return {
    id: Number(row.id),
    name: row.name,
    path: row.path || '',
    trustedAt: iso(row.trustedAt),
    createdAt: iso(row.createdAt),
  };
}

async function userWithRole(userId) {
  const orm = await getOrm();
  const rows = await orm
    .select({
      id: schema.users.id,
      email: schema.users.email,
      username: schema.users.username,
      displayName: schema.users.displayName,
      avatarUrl: schema.users.avatarUrl,
      status: schema.users.status,
      emailVerifiedAt: schema.users.emailVerifiedAt,
      lastLoginAt: schema.users.lastLoginAt,
      createdAt: schema.users.createdAt,
      role: schema.roles.name,
    })
    .from(schema.users)
    .innerJoin(schema.roles, eq(schema.users.roleId, schema.roles.id))
    .where(eq(schema.users.id, userId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    email: row.email,
    username: row.username,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl || null,
    role: row.role,
    status: row.status,
    emailVerified: Boolean(row.emailVerifiedAt),
    createdAt: iso(row.createdAt),
    lastLoginAt: iso(row.lastLoginAt),
  };
}

async function messageCounts(orm, conversationIds) {
  if (!conversationIds.length) return {};
  const rows = await orm
    .select({ conversationId: schema.messages.conversationId, total: count() })
    .from(schema.messages)
    .where(inArray(schema.messages.conversationId, conversationIds))
    .groupBy(schema.messages.conversationId);
  const map = {};
  for (const row of rows) map[Number(row.conversationId)] = Number(row.total);
  return map;
}

export async function createPairingCode(userId) {
  const orm = await getOrm();
  const code = pairingCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await orm.insert(schema.devicePairings).values({
    userId,
    codeHash: sha256(code),
    expiresAt,
    createdAt: new Date(),
  });
  return { code, expiresAt: expiresAt.toISOString(), expiresInSeconds: 600 };
}

export async function listPairingSessions(userId) {
  const orm = await getOrm();
  const rows = await orm
    .select({
      id: schema.devicePairings.id,
      deviceName: schema.devicePairings.deviceName,
      expiresAt: schema.devicePairings.expiresAt,
      usedAt: schema.devicePairings.usedAt,
      createdAt: schema.devicePairings.createdAt,
    })
    .from(schema.devicePairings)
    .where(eq(schema.devicePairings.userId, userId))
    .orderBy(desc(schema.devicePairings.createdAt))
    .limit(8);
  return rows.map((row) => ({
    id: Number(row.id),
    deviceName: row.deviceName || null,
    expiresAt: iso(row.expiresAt),
    usedAt: iso(row.usedAt),
    expired: row.usedAt ? false : new Date(row.expiresAt).getTime() < Date.now(),
    createdAt: iso(row.createdAt),
  }));
}

async function attachDevice(user, apiKeyRecord, deviceName, platform, req) {
  const orm = await getOrm();
  const label = String(deviceName || '').trim().slice(0, 80) || `${platform === 'darwin' ? 'Mac' : platform === 'linux' ? 'Linux PC' : 'Windows PC'}`;
  const inserted = await orm
    .insert(schema.userDevices)
    .values({
      userId: user.id,
      deviceName: label,
      platform: String(platform || 'windows').slice(0, 30),
      apiKeyId: apiKeyRecord.id,
      lastIp: req.ip || null,
      lastSeenAt: new Date(),
      syncState: { client: 'pixelforge-desktop', shell: 'PixelForge', syncedAt: new Date().toISOString() },
      createdAt: new Date(),
    })
    .returning();
  return normalizeDevice(inserted[0]);
}

export async function loginForDevice({ email, password, deviceName, platform }, req) {
  const user = await authenticateUser(email, password, req);
  const label = String(deviceName || '').trim().slice(0, 60) || 'PixelForge Desktop';
  const { key, record } = await issueApiKey(user.id, `Desktop: ${label}`, ['desktop', 'sync', 'generate']);
  const device = await attachDevice(user, record, label, platform, req);
  return { user, token: key, device };
}

export async function redeemPairingCode({ code, deviceName, platform }, req) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!/^PF-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
    throw Object.assign(new Error('Enter a valid pairing code (PF-XXXX-XXXX).'), { status: 400 });
  }
  const orm = await getOrm();
  const found = await orm
    .select()
    .from(schema.devicePairings)
    .where(and(
      eq(schema.devicePairings.codeHash, sha256(normalized)),
      isNull(schema.devicePairings.usedAt),
      gt(schema.devicePairings.expiresAt, new Date()),
    ))
    .limit(1);
  if (!found.length) throw Object.assign(new Error('This pairing code is invalid or has expired.'), { status: 400 });
  const pairing = found[0];
  const user = await userWithRole(pairing.userId);
  if (!user) throw Object.assign(new Error('Account not found.'), { status: 404 });
  await orm.update(schema.devicePairings).set({ usedAt: new Date(), deviceName: String(deviceName || '').trim().slice(0, 80) || null }).where(eq(schema.devicePairings.id, pairing.id));
  const label = String(deviceName || '').trim().slice(0, 60) || 'PixelForge Desktop';
  const { key, record } = await issueApiKey(user.id, `Desktop: ${label}`, ['desktop', 'sync', 'generate']);
  const device = await attachDevice(user, record, label, platform, req);
  return { user, token: key, device };
}

export async function touchDevice(userId, apiKeyId, syncState = {}) {
  const orm = await getOrm();
  const existing = await orm
    .select()
    .from(schema.userDevices)
    .where(and(eq(schema.userDevices.userId, userId), eq(schema.userDevices.apiKeyId, apiKeyId)))
    .limit(1);
  const now = new Date();
  const state = { ...(existing[0]?.syncState || {}), ...(syncState || {}), syncedAt: now.toISOString() };
  if (existing.length) {
    const updated = await orm
      .update(schema.userDevices)
      .set({ lastSeenAt: now, syncState: state })
      .where(eq(schema.userDevices.id, existing[0].id))
      .returning();
    return normalizeDevice(updated[0]);
  }
  const inserted = await orm
    .insert(schema.userDevices)
    .values({
      userId,
      deviceName: 'PixelForge Desktop',
      platform: 'windows',
      apiKeyId,
      lastSeenAt: now,
      syncState: state,
      createdAt: now,
    })
    .returning();
  return normalizeDevice(inserted[0]);
}

export async function listDevices(userId) {
  const orm = await getOrm();
  const rows = await orm
    .select({
      device: schema.userDevices,
      keyName: schema.apiKeys.name,
      keyPrefix: schema.apiKeys.keyPrefix,
      keyLastUsedAt: schema.apiKeys.lastUsedAt,
      keyRevokedAt: schema.apiKeys.revokedAt,
    })
    .from(schema.userDevices)
    .leftJoin(schema.apiKeys, eq(schema.userDevices.apiKeyId, schema.apiKeys.id))
    .where(eq(schema.userDevices.userId, userId))
    .orderBy(desc(schema.userDevices.lastSeenAt));
  return rows.map((row) => ({
    ...normalizeDevice(row.device),
    keyName: row.keyName || null,
    keyPrefix: row.keyPrefix || null,
    keyLastUsedAt: iso(row.keyLastUsedAt),
    revokedAt: iso(row.keyRevokedAt),
  }));
}

export async function revokeDevice(userId, deviceId) {
  const orm = await getOrm();
  const rows = await orm
    .select()
    .from(schema.userDevices)
    .where(and(eq(schema.userDevices.userId, userId), eq(schema.userDevices.id, Number(deviceId))))
    .limit(1);
  if (!rows.length) throw Object.assign(new Error('Device not found.'), { status: 404 });
  const device = rows[0];
  if (device.apiKeyId) {
    await orm.update(schema.apiKeys).set({ revokedAt: new Date() }).where(eq(schema.apiKeys.id, device.apiKeyId));
  }
  await orm.delete(schema.userDevices).where(eq(schema.userDevices.id, device.id));
  return { ok: true };
}

export async function getConversations(userId) {
  const orm = await getOrm();
  const rows = await orm
    .select()
    .from(schema.conversations)
    .where(eq(schema.conversations.userId, userId))
    .orderBy(desc(schema.conversations.updatedAt))
    .limit(100);
  const ids = rows.map((row) => row.id);
  const counts = await messageCounts(orm, ids);
  const lastMessages = {};
  if (ids.length) {
    const recent = await orm
      .select()
      .from(schema.messages)
      .where(inArray(schema.messages.conversationId, ids))
      .orderBy(desc(schema.messages.id))
      .limit(300);
    for (const message of recent) {
      const id = Number(message.conversationId);
      if (!(id in lastMessages)) lastMessages[id] = { role: message.role, preview: String(message.content || '').slice(0, 140), createdAt: iso(message.createdAt) };
    }
  }
  return rows.map((row) => normalizeConversation(row, counts[Number(row.id)] || 0, lastMessages[Number(row.id)] || null));
}

export async function createConversation(userId, body = {}) {
  const orm = await getOrm();
  const now = new Date();
  const rows = await orm
    .insert(schema.conversations)
    .values({
      userId,
      title: String(body.title || 'New chat').trim().slice(0, 160) || 'New chat',
      systemPrompt: body.systemPrompt ? String(body.systemPrompt).slice(0, 8000) : null,
      workspaceId: body.workspaceId ? Number(body.workspaceId) : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return normalizeConversation(rows[0], 0, null);
}

async function ownedConversation(orm, userId, id) {
  const rows = await orm
    .select()
    .from(schema.conversations)
    .where(and(eq(schema.conversations.id, Number(id)), eq(schema.conversations.userId, userId)))
    .limit(1);
  return rows[0] || null;
}

export async function getConversationMessages(userId, conversationId) {
  const orm = await getOrm();
  const conversation = await ownedConversation(orm, userId, conversationId);
  if (!conversation) throw Object.assign(new Error('Conversation not found.'), { status: 404 });
  const rows = await orm
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.conversationId, conversation.id))
    .orderBy(schema.messages.id);
  return { conversation: normalizeConversation(conversation, rows.length, null), messages: rows.map(normalizeMessage) };
}

export async function addConversationMessage(userId, conversationId, body = {}) {
  const orm = await getOrm();
  const conversation = await ownedConversation(orm, userId, conversationId);
  if (!conversation) throw Object.assign(new Error('Conversation not found.'), { status: 404 });
  const role = ['system', 'user', 'assistant', 'tool'].includes(body.role) ? body.role : 'user';
  const content = String(body.content || '').slice(0, 100000);
  if (!content.trim()) throw Object.assign(new Error('Message content is required.'), { status: 400 });
  const now = new Date();
  const inserted = await orm
    .insert(schema.messages)
    .values({
      conversationId: conversation.id,
      role,
      content,
      tokenCount: body.tokenCount === undefined ? null : Number(body.tokenCount) || null,
      modelKey: body.modelKey ? String(body.modelKey).slice(0, 160) : null,
      createdAt: now,
    })
    .returning();
  await orm.update(schema.conversations).set({ updatedAt: now }).where(eq(schema.conversations.id, conversation.id));
  if (body.title && !conversation.title) {
    await orm.update(schema.conversations).set({ title: String(body.title).slice(0, 160) }).where(eq(schema.conversations.id, conversation.id));
  }
  return normalizeMessage(inserted[0]);
}

export async function updateConversation(userId, conversationId, body = {}) {
  const orm = await getOrm();
  const conversation = await ownedConversation(orm, userId, conversationId);
  if (!conversation) throw Object.assign(new Error('Conversation not found.'), { status: 404 });
  const patch = { updatedAt: new Date() };
  if (body.title !== undefined) patch.title = String(body.title).trim().slice(0, 160) || 'Untitled chat';
  if (body.archived !== undefined) patch.archivedAt = body.archived ? new Date() : null;
  const rows = await orm.update(schema.conversations).set(patch).where(eq(schema.conversations.id, conversation.id)).returning();
  return normalizeConversation(rows[0], 0, null);
}

export async function deleteConversation(userId, conversationId) {
  const orm = await getOrm();
  const conversation = await ownedConversation(orm, userId, conversationId);
  if (!conversation) throw Object.assign(new Error('Conversation not found.'), { status: 404 });
  await orm.delete(schema.conversations).where(eq(schema.conversations.id, conversation.id));
  return { ok: true };
}

export async function getWorkspaces(userId) {
  const orm = await getOrm();
  const rows = await orm
    .select()
    .from(schema.workspaces)
    .where(eq(schema.workspaces.userId, userId))
    .orderBy(desc(schema.workspaces.createdAt));
  return rows.map(normalizeWorkspace);
}

export async function createWorkspace(userId, body = {}) {
  const orm = await getOrm();
  const name = String(body.name || '').trim().slice(0, 120) || 'Workspace';
  const pathValue = String(body.path || '').trim().slice(0, 500);
  const rows = await orm
    .insert(schema.workspaces)
    .values({
      userId,
      name,
      path: pathValue || null,
      trustedAt: body.trusted ? new Date() : null,
      createdAt: new Date(),
    })
    .returning();
  return normalizeWorkspace(rows[0]);
}

export async function getProviderCredentials(userId, { decrypt = false } = {}) {
  const orm = await getOrm();
  const rows = await orm
    .select({
      credential: schema.providerCredentials,
      providerSlug: schema.providers.slug,
      providerName: schema.providers.name,
      providerKind: schema.providers.kind,
      providerBaseUrl: schema.providers.baseUrl,
    })
    .from(schema.providerCredentials)
    .innerJoin(schema.providers, eq(schema.providerCredentials.providerId, schema.providers.id))
    .where(eq(schema.providerCredentials.userId, userId))
    .orderBy(desc(schema.providerCredentials.createdAt));
  return rows.map((row) => ({
    id: Number(row.credential.id),
    provider: row.providerSlug,
    providerName: row.providerName,
    providerKind: row.providerKind,
    label: row.credential.label,
    keyHint: row.credential.keyHint || '••••',
    baseUrl: row.credential.baseUrlOverride || row.providerBaseUrl || null,
    baseUrlOverride: row.credential.baseUrlOverride || null,
    defaultModel: row.credential.defaultModel || null,
    apiKey: decrypt ? decryptSecret(row.credential.encryptedKey) : undefined,
    lastTestedAt: iso(row.credential.lastTestedAt),
    createdAt: iso(row.credential.createdAt),
  }));
}

export async function saveProviderCredential(userId, body = {}) {
  const rawKey = String(body.apiKey || '').trim();
  if (rawKey.length < 8) throw Object.assign(new Error('Enter a valid provider API key.'), { status: 400 });
  const slug = String(body.providerSlug || 'openai').trim().toLowerCase();
  const orm = await getOrm();
  const provider = await orm.select().from(schema.providers).where(eq(schema.providers.slug, slug)).limit(1);
  if (!provider.length) throw Object.assign(new Error('Unknown AI provider.'), { status: 400 });
  const hint = rawKey.length <= 4 ? '••••' : `${rawKey.slice(0, 3)}…${rawKey.slice(-4)}`;
  const now = new Date();
  const existing = await orm
    .select()
    .from(schema.providerCredentials)
    .where(and(eq(schema.providerCredentials.userId, userId), eq(schema.providerCredentials.providerId, provider[0].id), eq(schema.providerCredentials.label, String(body.label || provider[0].slug).slice(0, 80))))
    .limit(1);
  if (existing.length) {
    const updated = await orm
      .update(schema.providerCredentials)
      .set({
        encryptedKey: encryptSecret(rawKey),
        keyHint: hint,
        baseUrlOverride: String(body.baseUrlOverride || '').trim() || null,
        defaultModel: String(body.defaultModel || '').trim() || null,
        updatedAt: now,
      })
      .where(eq(schema.providerCredentials.id, existing[0].id))
      .returning();
    return { id: Number(updated[0].id), provider: slug, label: updated[0].label, keyHint: hint, updated: true };
  }
  const inserted = await orm
    .insert(schema.providerCredentials)
    .values({
      userId,
      providerId: provider[0].id,
      label: String(body.label || provider[0].slug).slice(0, 80),
      encryptedKey: encryptSecret(rawKey),
      keyHint: hint,
      baseUrlOverride: String(body.baseUrlOverride || '').trim() || null,
      defaultModel: String(body.defaultModel || '').trim() || null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return { id: Number(inserted[0].id), provider: slug, label: inserted[0].label, keyHint: hint, updated: false };
}

export async function getAccountSnapshot(userId) {
  const orm = await getOrm();
  const [prefs, credits, generations, assetRows] = await Promise.all([
    orm.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId)).limit(1),
    orm.select().from(schema.creditBalances).where(eq(schema.creditBalances.userId, userId)).limit(1),
    orm.select().from(schema.generations).where(eq(schema.generations.userId, userId)).orderBy(desc(schema.generations.createdAt)).limit(8),
    orm.select().from(schema.assets).where(eq(schema.assets.userId, userId)).orderBy(desc(schema.assets.createdAt)).limit(12),
  ]);
  const subs = await orm
    .select({
      status: schema.subscriptions.status,
      currentPeriodStart: schema.subscriptions.currentPeriodStart,
      currentPeriodEnd: schema.subscriptions.currentPeriodEnd,
      planCode: schema.plans.code,
      planName: schema.plans.name,
      generationQuota: schema.plans.generationQuota,
      priceCents: schema.plans.priceCents,
      currency: schema.plans.currency,
    })
    .from(schema.subscriptions)
    .innerJoin(schema.plans, eq(schema.subscriptions.planId, schema.plans.id))
    .where(eq(schema.subscriptions.userId, userId))
    .orderBy(desc(schema.subscriptions.createdAt))
    .limit(1);
  const pref = prefs[0] || {};
  return {
    preferences: {
      theme: pref.theme || 'dark',
      language: pref.language || 'en',
      defaultProvider: pref.defaultProvider || 'local',
      defaultCharacterSize: Number(pref.defaultCharacterSize || 256),
      defaultBackgroundWidth: Number(pref.defaultBackgroundWidth || 256),
      defaultBackgroundHeight: Number(pref.defaultBackgroundHeight || 144),
      defaultSteps: Number(pref.defaultSteps || 20),
      defaultGuidance: Number(pref.defaultGuidance || 6.5),
      defaultStylePreset: pref.defaultStylePreset || 'rpg',
      emailNotifications: pref.emailNotifications !== false,
      marketingOptIn: Boolean(pref.marketingOptIn),
    },
    credits: {
      balance: Number(credits[0]?.balance || 0),
      lifetimeEarned: Number(credits[0]?.lifetimeEarned || 0),
      lifetimeSpent: Number(credits[0]?.lifetimeSpent || 0),
    },
    plan: subs[0] ? {
      code: subs[0].planCode,
      name: subs[0].planName,
      status: subs[0].status,
      priceCents: Number(subs[0].priceCents || 0),
      currency: subs[0].currency || 'USD',
      generationQuota: Number(subs[0].generationQuota || 0),
      currentPeriodEnd: iso(subs[0].currentPeriodEnd),
    } : null,
    recentGenerations: generations.map((g) => ({
      id: g.id,
      kind: g.kind,
      prompt: g.prompt,
      width: g.width,
      height: g.height,
      status: g.status,
      model: g.model,
      createdAt: iso(g.createdAt),
    })),
    recentAssets: assetRows.map((a) => ({
      id: Number(a.id),
      name: a.name,
      kind: a.kind,
      fileUrl: a.fileUrl,
      width: a.width,
      height: a.height,
      createdAt: iso(a.createdAt),
    })),
  };
}

export async function getClientBootstrap(user) {
  const [snapshot, credentials, conversationsList, workspaceList] = await Promise.all([
    getAccountSnapshot(user.id),
    getProviderCredentials(user.id, { decrypt: true }),
    getConversations(user.id),
    getWorkspaces(user.id),
  ]);
  return {
    user,
    ...snapshot,
    providerCredentials: credentials,
    conversations: conversationsList,
    workspaces: workspaceList,
    syncedAt: new Date().toISOString(),
  };
}

export async function getWebSyncOverview(user) {
  const [devices, conversationsList, workspaceList, credentials, account, pairings] = await Promise.all([
    listDevices(user.id),
    getConversations(user.id),
    getWorkspaces(user.id),
    getProviderCredentials(user.id, { decrypt: false }),
    getAccountSnapshot(user.id),
    listPairingSessions(user.id),
  ]);
  return {
    user,
    devices,
    conversations: conversationsList,
    workspaces: workspaceList,
    credentials,
    pairings,
    credits: account.credits,
    plan: account.plan,
    preferences: account.preferences,
    syncedAt: new Date().toISOString(),
  };
}
