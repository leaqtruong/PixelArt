import {
  pgSchema,
  bigserial,
  bigint,
  text,
  timestamp,
  boolean,
  integer,
  jsonb,
  numeric,
} from 'drizzle-orm/pg-core';

export const identity = pgSchema('identity');
export const ai = pgSchema('ai');
export const studio = pgSchema('studio');
export const billing = pgSchema('billing');

/* identity */
export const roles = identity.table('roles', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const users = identity.table('users', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  email: text('email').notNull(),
  username: text('username'),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name'),
  avatarUrl: text('avatar_url'),
  roleId: bigint('role_id', { mode: 'number' }).notNull(),
  status: text('status').notNull(),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

export const userPreferences = identity.table('user_preferences', {
  userId: bigint('user_id', { mode: 'number' }).primaryKey(),
  theme: text('theme'),
  language: text('language'),
  defaultProvider: text('default_provider'),
  defaultCharacterSize: integer('default_character_size'),
  defaultBackgroundWidth: integer('default_background_width'),
  defaultBackgroundHeight: integer('default_background_height'),
  defaultSteps: integer('default_steps'),
  defaultGuidance: numeric('default_guidance'),
  defaultStylePreset: text('default_style_preset'),
  emailNotifications: boolean('email_notifications'),
  marketingOptIn: boolean('marketing_opt_in'),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

export const apiKeys = identity.table('api_keys', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull(),
  scopes: text('scopes').array(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const userDevices = identity.table('user_devices', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  deviceName: text('device_name'),
  platform: text('platform'),
  apiKeyId: bigint('api_key_id', { mode: 'number' }),
  lastIp: text('last_ip'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  syncState: jsonb('sync_state'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const devicePairings = identity.table('device_pairings', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  codeHash: text('code_hash').notNull(),
  deviceName: text('device_name'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const auditLogs = identity.table('audit_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }),
  actorRole: text('actor_role'),
  action: text('action').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  metadata: jsonb('metadata'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const notifications = identity.table('notifications', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body'),
  link: text('link'),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

/* ai */
export const providers = ai.table('providers', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  baseUrl: text('base_url'),
  docsUrl: text('docs_url'),
  isActive: boolean('is_active'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const providerCredentials = ai.table('provider_credentials', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  providerId: bigint('provider_id', { mode: 'number' }).notNull(),
  label: text('label').notNull(),
  encryptedKey: text('encrypted_key').notNull(),
  keyHint: text('key_hint'),
  baseUrlOverride: text('base_url_override'),
  defaultModel: text('default_model'),
  lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

export const aiModels = ai.table('ai_models', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  providerId: bigint('provider_id', { mode: 'number' }).notNull(),
  modelKey: text('model_key').notNull(),
  displayName: text('display_name'),
  contextWindow: integer('context_window'),
  supportsVision: boolean('supports_vision'),
  supportsTools: boolean('supports_tools'),
  isActive: boolean('is_active'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const workspaces = ai.table('workspaces', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  name: text('name').notNull(),
  path: text('path'),
  trustedAt: timestamp('trusted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const conversations = ai.table('conversations', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  providerId: bigint('provider_id', { mode: 'number' }),
  modelId: bigint('model_id', { mode: 'number' }),
  workspaceId: bigint('workspace_id', { mode: 'number' }),
  title: text('title'),
  systemPrompt: text('system_prompt'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

export const messages = ai.table('messages', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  conversationId: bigint('conversation_id', { mode: 'number' }).notNull(),
  role: text('role').notNull(),
  content: text('content'),
  tokenCount: integer('token_count'),
  modelKey: text('model_key'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

/* studio */
export const modelVersions = studio.table('model_versions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: text('name').notNull(),
  version: text('version'),
  kind: text('kind'),
  baseModel: text('base_model'),
  filePath: text('file_path'),
  active: boolean('active'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const generations = studio.table('generations', {
  id: text('id').primaryKey(),
  userId: bigint('user_id', { mode: 'number' }),
  kind: text('kind').notNull(),
  provider: text('provider'),
  model: text('model'),
  prompt: text('prompt').notNull(),
  width: integer('width'),
  height: integer('height'),
  status: text('status').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

export const assets = studio.table('assets', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  fileUrl: text('file_url').notNull(),
  width: integer('width'),
  height: integer('height'),
  createdAt: timestamp('created_at', { withTimezone: true }),
});

/* billing */
export const creditBalances = billing.table('credit_balances', {
  userId: bigint('user_id', { mode: 'number' }).primaryKey(),
  balance: integer('balance').notNull(),
  lifetimeEarned: integer('lifetime_earned').notNull(),
  lifetimeSpent: integer('lifetime_spent').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

export const plans = billing.table('plans', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  priceCents: integer('price_cents'),
  currency: text('currency'),
  generationQuota: integer('generation_quota'),
});

export const subscriptions = billing.table('subscriptions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  planId: bigint('plan_id', { mode: 'number' }).notNull(),
  status: text('status').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  cancelAt: timestamp('cancel_at', { withTimezone: true }),
  canceledAt: timestamp('canceled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});
