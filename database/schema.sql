-- PixelForge database schema (PostgreSQL 14+ / PGlite compatible)
-- 8 schemas, 80+ tables. Apply with: psql "$DATABASE_URL" -f database/schema.sql

CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS billing;
CREATE SCHEMA IF NOT EXISTS studio;
CREATE SCHEMA IF NOT EXISTS training;
CREATE SCHEMA IF NOT EXISTS ai;
CREATE SCHEMA IF NOT EXISTS community;
CREATE SCHEMA IF NOT EXISTS support;
CREATE SCHEMA IF NOT EXISTS analytics;

-- ============================================================
-- identity
-- ============================================================
CREATE TABLE IF NOT EXISTS identity.roles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity.users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  username TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  role_id BIGINT NOT NULL REFERENCES identity.roles(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  email_verified_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_users_role ON identity.users(role_id);
CREATE INDEX IF NOT EXISTS idx_users_status ON identity.users(status);

CREATE TABLE IF NOT EXISTS identity.user_profiles (
  user_id BIGINT PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  bio TEXT,
  country TEXT,
  timezone TEXT,
  website TEXT,
  company TEXT,
  favorite_style TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity.user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'dark',
  language TEXT NOT NULL DEFAULT 'en',
  default_provider TEXT NOT NULL DEFAULT 'local',
  default_character_size INT NOT NULL DEFAULT 256,
  default_background_width INT NOT NULL DEFAULT 256,
  default_background_height INT NOT NULL DEFAULT 144,
  default_steps INT NOT NULL DEFAULT 20,
  default_guidance NUMERIC(4,1) NOT NULL DEFAULT 6.5,
  default_style_preset TEXT NOT NULL DEFAULT 'rpg',
  email_notifications BOOLEAN NOT NULL DEFAULT true,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity.sessions (
  id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON identity.sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON identity.sessions(expires_at);

CREATE TABLE IF NOT EXISTS identity.login_attempts (
  id BIGSERIAL PRIMARY KEY,
  email TEXT,
  ip_address TEXT,
  success BOOLEAN NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON identity.login_attempts(email, created_at);

CREATE TABLE IF NOT EXISTS identity.password_resets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity.email_verifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity.api_keys (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['generate']::TEXT[],
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON identity.api_keys(user_id);

CREATE TABLE IF NOT EXISTS identity.oauth_accounts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_account_id)
);

CREATE TABLE IF NOT EXISTS identity.user_devices (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  device_name TEXT,
  platform TEXT,
  api_key_id BIGINT REFERENCES identity.api_keys(id) ON DELETE SET NULL,
  last_ip TEXT,
  last_seen_at TIMESTAMPTZ,
  sync_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE identity.user_devices ADD COLUMN IF NOT EXISTS api_key_id BIGINT REFERENCES identity.api_keys(id) ON DELETE SET NULL;
ALTER TABLE identity.user_devices ADD COLUMN IF NOT EXISTS sync_state JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS identity.device_pairings (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  device_name TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_device_pairings_user ON identity.device_pairings(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS identity.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON identity.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON identity.audit_logs(user_id);

CREATE TABLE IF NOT EXISTS identity.notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON identity.notifications(user_id, read_at);

-- ============================================================
-- billing
-- ============================================================
CREATE TABLE IF NOT EXISTS billing.plans (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  price_cents INT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  interval TEXT NOT NULL DEFAULT 'month',
  generation_quota INT NOT NULL DEFAULT 100,
  max_loras INT NOT NULL DEFAULT 1,
  max_resolution INT NOT NULL DEFAULT 512,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing.subscriptions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  plan_id BIGINT NOT NULL REFERENCES billing.plans(id),
  status TEXT NOT NULL DEFAULT 'active',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON billing.subscriptions(user_id);

CREATE TABLE IF NOT EXISTS billing.invoices (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  subscription_id BIGINT REFERENCES billing.subscriptions(id) ON DELETE SET NULL,
  number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  subtotal_cents INT NOT NULL DEFAULT 0,
  tax_cents INT NOT NULL DEFAULT 0,
  total_cents INT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  issued_at TIMESTAMPTZ,
  due_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing.invoice_items (
  id BIGSERIAL PRIMARY KEY,
  invoice_id BIGINT NOT NULL REFERENCES billing.invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit_price_cents INT NOT NULL DEFAULT 0,
  amount_cents INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS billing.payments (
  id BIGSERIAL PRIMARY KEY,
  invoice_id BIGINT REFERENCES billing.invoices(id) ON DELETE SET NULL,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  provider TEXT,
  provider_payment_id TEXT,
  amount_cents INT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending',
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing.credit_balances (
  user_id BIGINT PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  balance INT NOT NULL DEFAULT 0,
  lifetime_earned INT NOT NULL DEFAULT 0,
  lifetime_spent INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing.credit_transactions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  amount INT NOT NULL,
  kind TEXT NOT NULL,
  reason TEXT,
  reference_type TEXT,
  reference_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_tx_user ON billing.credit_transactions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing.coupons (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  percent_off INT,
  amount_off_cents INT,
  max_redemptions INT,
  redeemed_count INT NOT NULL DEFAULT 0,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing.coupon_redemptions (
  id BIGSERIAL PRIMARY KEY,
  coupon_id BIGINT NOT NULL REFERENCES billing.coupons(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  invoice_id BIGINT REFERENCES billing.invoices(id) ON DELETE SET NULL,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, user_id)
);

CREATE TABLE IF NOT EXISTS billing.usage_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'count',
  reference_type TEXT,
  reference_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_usage_events_user ON billing.usage_events(user_id, created_at DESC);

-- ============================================================
-- studio
-- ============================================================
CREATE TABLE IF NOT EXISTS studio.projects (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT,
  description TEXT,
  cover_url TEXT,
  is_public BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_projects_user ON studio.projects(user_id);

CREATE TABLE IF NOT EXISTS studio.folders (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  project_id BIGINT NOT NULL REFERENCES studio.projects(id) ON DELETE CASCADE,
  parent_id BIGINT REFERENCES studio.folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.assets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  project_id BIGINT REFERENCES studio.projects(id) ON DELETE SET NULL,
  folder_id BIGINT REFERENCES studio.folders(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'character',
  file_url TEXT NOT NULL,
  thumb_url TEXT,
  width INT,
  height INT,
  bytes BIGINT,
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  palette TEXT,
  seed BIGINT,
  prompt TEXT,
  negative_prompt TEXT,
  model TEXT,
  provider TEXT,
  status TEXT NOT NULL DEFAULT 'ready',
  is_public BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_assets_user ON studio.assets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assets_kind ON studio.assets(kind);

CREATE TABLE IF NOT EXISTS studio.tags (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.asset_tags (
  asset_id BIGINT NOT NULL REFERENCES studio.assets(id) ON DELETE CASCADE,
  tag_id BIGINT NOT NULL REFERENCES studio.tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (asset_id, tag_id)
);

CREATE TABLE IF NOT EXISTS studio.collections (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT,
  description TEXT,
  is_public BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.collection_items (
  collection_id BIGINT NOT NULL REFERENCES studio.collections(id) ON DELETE CASCADE,
  asset_id BIGINT NOT NULL REFERENCES studio.assets(id) ON DELETE CASCADE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, asset_id)
);

CREATE TABLE IF NOT EXISTS studio.favorites (
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  asset_id BIGINT NOT NULL REFERENCES studio.assets(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, asset_id)
);

CREATE TABLE IF NOT EXISTS studio.asset_comments (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT NOT NULL REFERENCES studio.assets(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.asset_reports (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT NOT NULL REFERENCES studio.assets(id) ON DELETE CASCADE,
  reporter_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS studio.generations (
  id TEXT PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  asset_id BIGINT REFERENCES studio.assets(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  prompt TEXT NOT NULL,
  negative_prompt TEXT,
  width INT,
  height INT,
  steps INT,
  guidance NUMERIC(4,1),
  style_scale NUMERIC(3,2),
  palette TEXT,
  seed BIGINT,
  status TEXT NOT NULL DEFAULT 'queued',
  duration_ms INT,
  error_message TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_generations_user ON studio.generations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generations_status ON studio.generations(status);

CREATE TABLE IF NOT EXISTS studio.generation_batches (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  generation_id TEXT REFERENCES studio.generations(id) ON DELETE SET NULL,
  count INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.model_versions (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT,
  kind TEXT NOT NULL DEFAULT 'lora',
  base_model TEXT,
  file_path TEXT,
  size_bytes BIGINT,
  sha256 TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.model_downloads (
  id BIGSERIAL PRIMARY KEY,
  model_version_id BIGINT REFERENCES studio.model_versions(id) ON DELETE SET NULL,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS studio.presets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE CASCADE,
  tool TEXT NOT NULL,
  name TEXT NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.palettes (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  colors JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_builtin BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.style_presets (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  prompt TEXT NOT NULL,
  palette_slug TEXT REFERENCES studio.palettes(slug) ON UPDATE CASCADE ON DELETE SET NULL,
  preview_url TEXT,
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.showcase_items (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT REFERENCES studio.assets(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  category TEXT NOT NULL,
  image_url TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  featured BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.generation_feedback (
  id BIGSERIAL PRIMARY KEY,
  generation_id TEXT REFERENCES studio.generations(id) ON DELETE SET NULL,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  rating INT CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studio.gallery_items (
  id TEXT PRIMARY KEY,
  job_id TEXT,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  file TEXT,
  url TEXT NOT NULL,
  mode TEXT,
  kind TEXT,
  prompt TEXT,
  provider TEXT,
  model TEXT,
  width INT,
  height INT,
  size JSONB,
  palette TEXT,
  seed BIGINT,
  frames JSONB,
  tool TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gallery_items_created ON studio.gallery_items(created_at DESC);

CREATE TABLE IF NOT EXISTS studio.tools (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  file TEXT NOT NULL,
  icon TEXT,
  description TEXT NOT NULL,
  dock_name TEXT,
  dock_sub TEXT,
  dock_image TEXT,
  dock_featured BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- training
-- ============================================================
CREATE TABLE IF NOT EXISTS training.datasets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  source TEXT,
  license TEXT,
  image_count INT NOT NULL DEFAULT 0,
  categories JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'ready',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training.dataset_items (
  id BIGSERIAL PRIMARY KEY,
  dataset_id BIGINT NOT NULL REFERENCES training.datasets(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  caption TEXT,
  category TEXT NOT NULL DEFAULT 'sprite',
  width INT,
  height INT,
  sha256 TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dataset_items_dataset ON training.dataset_items(dataset_id);

CREATE TABLE IF NOT EXISTS training.dataset_sources (
  id BIGSERIAL PRIMARY KEY,
  dataset_id BIGINT NOT NULL REFERENCES training.datasets(id) ON DELETE CASCADE,
  pack_name TEXT NOT NULL,
  creator TEXT,
  license TEXT,
  url TEXT,
  extracted_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training.training_runs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  dataset_id BIGINT REFERENCES training.datasets(id) ON DELETE SET NULL,
  base_model TEXT,
  output_model_id BIGINT REFERENCES studio.model_versions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  resolution INT NOT NULL DEFAULT 512,
  rank INT NOT NULL DEFAULT 32,
  alpha INT NOT NULL DEFAULT 32,
  steps INT,
  lr NUMERIC(8,2),
  batch_size INT NOT NULL DEFAULT 1,
  min_snr_gamma NUMERIC(4,1),
  noise_offset NUMERIC(4,3),
  caption_suffix TEXT,
  resumed_from TEXT,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training.training_checkpoints (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES training.training_runs(id) ON DELETE CASCADE,
  step INT NOT NULL,
  path TEXT,
  size_bytes BIGINT,
  loss NUMERIC(10,5),
  is_best BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training.training_metrics (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES training.training_runs(id) ON DELETE CASCADE,
  step INT NOT NULL,
  loss NUMERIC(10,5),
  avg_loss NUMERIC(10,5),
  learning_rate NUMERIC(12,4),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_training_metrics_run ON training.training_metrics(run_id, step);

CREATE TABLE IF NOT EXISTS training.evaluation_runs (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES training.training_runs(id) ON DELETE CASCADE,
  candidate_name TEXT NOT NULL,
  sharpness NUMERIC(6,2),
  edge_density NUMERIC(6,4),
  colors INT,
  notes TEXT,
  results JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training.dataset_downloads (
  id BIGSERIAL PRIMARY KEY,
  dataset_id BIGINT REFERENCES training.datasets(id) ON DELETE SET NULL,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- ============================================================
-- ai
-- ============================================================
CREATE TABLE IF NOT EXISTS ai.providers (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  base_url TEXT,
  docs_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.provider_credentials (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  provider_id BIGINT NOT NULL REFERENCES ai.providers(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  encrypted_key TEXT NOT NULL,
  key_hint TEXT,
  base_url_override TEXT,
  default_model TEXT,
  last_tested_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_provider_credentials_user ON ai.provider_credentials(user_id);

CREATE TABLE IF NOT EXISTS ai.ai_models (
  id BIGSERIAL PRIMARY KEY,
  provider_id BIGINT NOT NULL REFERENCES ai.providers(id) ON DELETE CASCADE,
  model_key TEXT NOT NULL,
  display_name TEXT,
  context_window INT,
  supports_vision BOOLEAN NOT NULL DEFAULT false,
  supports_tools BOOLEAN NOT NULL DEFAULT true,
  input_price_per_mtok NUMERIC(10,4),
  output_price_per_mtok NUMERIC(10,4),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider_id, model_key)
);

CREATE TABLE IF NOT EXISTS ai.workspaces (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  path TEXT,
  trusted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.conversations (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  provider_id BIGINT REFERENCES ai.providers(id) ON DELETE SET NULL,
  model_id BIGINT REFERENCES ai.ai_models(id) ON DELETE SET NULL,
  workspace_id BIGINT REFERENCES ai.workspaces(id) ON DELETE SET NULL,
  title TEXT,
  system_prompt TEXT,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_conversations_user ON ai.conversations(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai.messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES ai.conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  content TEXT,
  token_count INT,
  model_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON ai.messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS ai.message_attachments (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES ai.messages(id) ON DELETE CASCADE,
  file_name TEXT,
  mime_type TEXT,
  size_bytes BIGINT,
  storage_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.tool_calls (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT REFERENCES ai.messages(id) ON DELETE CASCADE,
  conversation_id BIGINT REFERENCES ai.conversations(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  status TEXT NOT NULL DEFAULT 'completed',
  duration_ms INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.agent_runs (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT REFERENCES ai.conversations(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'running',
  mode TEXT NOT NULL DEFAULT 'standard',
  tokens_in INT NOT NULL DEFAULT 0,
  tokens_out INT NOT NULL DEFAULT 0,
  cost_micros BIGINT NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.agent_steps (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES ai.agent_runs(id) ON DELETE CASCADE,
  step_index INT NOT NULL,
  kind TEXT NOT NULL,
  content TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.workspace_files (
  id BIGSERIAL PRIMARY KEY,
  workspace_id BIGINT NOT NULL REFERENCES ai.workspaces(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  language TEXT,
  size_bytes BIGINT,
  hash TEXT,
  last_modified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.permissions (
  id BIGSERIAL PRIMARY KEY,
  workspace_id BIGINT NOT NULL REFERENCES ai.workspaces(id) ON DELETE CASCADE,
  pattern TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'ask',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai.approval_requests (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES ai.agent_runs(id) ON DELETE CASCADE,
  tool_call_id BIGINT REFERENCES ai.tool_calls(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL,
  decision TEXT,
  decided_by BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- community
-- ============================================================
CREATE TABLE IF NOT EXISTS community.follows (
  follower_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  following_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);

CREATE TABLE IF NOT EXISTS community.likes (
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  asset_id BIGINT NOT NULL REFERENCES studio.assets(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, asset_id)
);

CREATE TABLE IF NOT EXISTS community.showcase_likes (
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  showcase_item_id BIGINT NOT NULL REFERENCES studio.showcase_items(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, showcase_item_id)
);

CREATE TABLE IF NOT EXISTS community.blog_posts (
  id BIGSERIAL PRIMARY KEY,
  author_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT,
  body TEXT,
  cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community.blog_comments (
  id BIGSERIAL PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES community.blog_posts(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community.announcements (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT,
  level TEXT NOT NULL DEFAULT 'info',
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DELETE FROM community.announcements a
  USING community.announcements b
  WHERE a.title = b.title AND a.id > b.id;

CREATE TABLE IF NOT EXISTS community.contests (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'upcoming',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community.contest_entries (
  id BIGSERIAL PRIMARY KEY,
  contest_id BIGINT NOT NULL REFERENCES community.contests(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  asset_id BIGINT REFERENCES studio.assets(id) ON DELETE SET NULL,
  votes INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community.badges (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community.user_badges (
  user_id BIGINT NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  badge_id BIGINT NOT NULL REFERENCES community.badges(id) ON DELETE CASCADE,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, badge_id)
);

-- ============================================================
-- support
-- ============================================================
CREATE TABLE IF NOT EXISTS support.tickets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  priority TEXT NOT NULL DEFAULT 'normal',
  category TEXT,
  assigned_to BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support.ticket_messages (
  id BIGSERIAL PRIMARY KEY,
  ticket_id BIGINT NOT NULL REFERENCES support.tickets(id) ON DELETE CASCADE,
  sender_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  is_internal BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support.faq_entries (
  id BIGSERIAL PRIMARY KEY,
  category TEXT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DELETE FROM support.faq_entries a
  USING support.faq_entries b
  WHERE a.question = b.question AND a.id > b.id;
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_faq_entries_question ON support.faq_entries(question);

CREATE TABLE IF NOT EXISTS support.contact_messages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT,
  email TEXT,
  subject TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support.feature_flags (
  id BIGSERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  description TEXT,
  enabled BOOLEAN NOT NULL DEFAULT false,
  rollout_percent INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support.settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support.legal_documents (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT,
  body TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, version)
);

CREATE TABLE IF NOT EXISTS support.cookie_consents (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  necessary BOOLEAN NOT NULL DEFAULT true,
  analytics BOOLEAN NOT NULL DEFAULT false,
  marketing BOOLEAN NOT NULL DEFAULT false,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- analytics
-- ============================================================
CREATE TABLE IF NOT EXISTS analytics.page_views (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  session_key TEXT,
  path TEXT,
  referrer TEXT,
  user_agent TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS analytics.events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_name ON analytics.events(name, created_at DESC);

CREATE TABLE IF NOT EXISTS analytics.search_queries (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  query TEXT NOT NULL,
  results_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS analytics.error_logs (
  id BIGSERIAL PRIMARY KEY,
  level TEXT NOT NULL DEFAULT 'error',
  message TEXT NOT NULL,
  stack TEXT,
  path TEXT,
  user_id BIGINT REFERENCES identity.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS analytics.daily_stats (
  day DATE PRIMARY KEY,
  new_users INT NOT NULL DEFAULT 0,
  generations INT NOT NULL DEFAULT 0,
  assets_created INT NOT NULL DEFAULT 0,
  revenue_cents INT NOT NULL DEFAULT 0,
  active_users INT NOT NULL DEFAULT 0
);

-- ============================================================
-- Seed reference data
-- ============================================================
INSERT INTO identity.roles (name, description) VALUES
  ('customer', 'Standard PixelForge customer'),
  ('creator', 'Verified creator with showcase publishing rights'),
  ('support', 'Support staff'),
  ('admin', 'Full administrative access')
ON CONFLICT (name) DO NOTHING;

INSERT INTO billing.plans (code, name, description, price_cents, generation_quota, max_loras, max_resolution, features) VALUES
  ('free', 'Starter', 'Studio access with core tools', 0, 50, 1, 512, '["50 credits every month","All 9 studio tools","Built-in styles and palettes","PNG and JPG export"]'::jsonb),
  ('pro', 'Pro', 'More credits for solo developers shipping a commercial game', 1900, 1000, 10, 512, '["1,000 credits every month","All 9 studio tools","Civitai checkpoints and LoRA presets","Web and desktop Device Sync"]'::jsonb),
  ('studio', 'Studio', 'Highest monthly credit allowance for larger teams and studios', 4900, 5000, 50, 512, '["5,000 credits every month","Everything in Pro","Civitai checkpoints and LoRA presets","Web and desktop Device Sync"]'::jsonb)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_cents = EXCLUDED.price_cents,
  generation_quota = EXCLUDED.generation_quota,
  max_loras = EXCLUDED.max_loras,
  max_resolution = EXCLUDED.max_resolution,
  features = EXCLUDED.features;

INSERT INTO studio.palettes (slug, name, colors, is_builtin) VALUES
  ('gameboy', 'Game Boy', '["#0f380f","#306230","#8bac0f","#9bbc0f"]'::jsonb, true),
  ('pico8', 'PICO-8', '["#000000","#1d2b53","#7e2553","#008751","#ab5236","#5f574f","#c2c3c7","#fff1e8","#ff004d","#ffa300","#ffec27","#00e436","#29adff","#83769c","#ff77a8","#ffccaa"]'::jsonb, true),
  ('sweetie16', 'Sweetie 16', '["#1a1c2c","#5d275d","#b13e53","#ef7d57","#ffcd75","#a7f070","#38b764","#257179","#29366f","#3b5dc9","#41a6f6","#73eff7","#f4f4f4","#94b0c2","#566c86","#333c57"]'::jsonb, true),
  ('endesga32', 'Endesga 32', '["#be4a2f","#d77643","#ead4aa","#e4a672","#b86f50","#733e39","#3e2731","#a22633","#e43b44","#f77622","#feae34","#fee761","#63c74d","#3e8948","#265c42","#193c3e","#124e89","#0099db","#2ce8f5","#ffffff","#c0cbdc","#8b9bb4","#5a6988","#3a4466","#262b44","#181425","#ff0044","#68386c","#b55088","#f6757a","#e8b796","#c28569"]'::jsonb, true),
  ('nes', 'NES', '["#000000","#fcfcfc","#f83800","#0058f8"]'::jsonb, true)
ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, colors = EXCLUDED.colors;

INSERT INTO studio.style_presets (slug, name, prompt, palette_slug, preview_url) VALUES
  ('rpg', '16-bit RPG', '16-bit SNES pixel art, rich shading, crisp pixels', 'sweetie16', '/assets/showcase/styles/rpg.png'),
  ('gameboy', 'Game Boy', 'Game Boy handheld pixel art, 4-color green palette, chunky pixels', 'gameboy', '/assets/showcase/styles/gameboy.png'),
  ('pico8', 'PICO-8', 'PICO-8 fantasy console pixel art, limited palette, chunky pixels', 'pico8', '/assets/showcase/styles/pico8.png'),
  ('nes', 'NES', 'NES 8-bit pixel art, limited palette, crisp blocky pixels', 'nes', '/assets/showcase/styles/nes.png'),
  ('dark', 'Dark fantasy', 'dark fantasy pixel art, moody lighting, rich shadows, detailed shading', NULL, NULL)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  prompt = EXCLUDED.prompt,
  palette_slug = EXCLUDED.palette_slug,
  preview_url = EXCLUDED.preview_url;

INSERT INTO studio.tools (slug, name, file, icon, description, dock_name, dock_sub, dock_image, dock_featured, sort_order) VALUES
  ('character', 'Character', 'character.html', '/assets/icons/character.png', 'Text prompt to transparent character sprite, 16 to 128 px, with palettes and style controls.', 'Character sprites', 'Prompt to sprite', '/assets/showcase/wizard.png', true, 1),
  ('background', 'Background', 'background.html', '/assets/icons/background.png', 'Full-frame pixel environments and scenery on square, 16:9 and 3:2 canvases.', 'Game backgrounds', 'Full-frame worlds', '/assets/showcase/forest.png', true, 2),
  ('rotations', 'Rotations', 'rotations.html', '/assets/icons/compass.png', '8-direction character views for top-down games, with an optional reference sprite.', '8-way rotations', 'Top-down views', '/assets/icons/compass.png', true, 3),
  ('civitai', 'Civitai', 'civitai.html', '/assets/icons/civitai.png', 'Search, download and apply SDXL checkpoints and style LoRAs from Civitai.', NULL, NULL, NULL, false, 4),
  ('animate', 'Animate', 'animate.html', '/assets/icons/animate.png', 'Turn one frame into a short looped action sequence.', 'Sprite animation', 'One frame to motion', '/assets/icons/animate.png', true, 5),
  ('tileset', 'Tileset', 'tileset.html', '/assets/icons/tileset.png', 'Two terrains become a connected Wang tileset, ready for maps.', 'Tilesets', 'Connected terrain', '/assets/icons/tileset.png', true, 6),
  ('edit', 'Edit', 'edit.html', '/assets/icons/edit.png', 'Change an existing sprite with a plain text instruction.', NULL, NULL, NULL, false, 7),
  ('convert', 'Convert', 'convert.html', '/assets/icons/convert.png', 'Photo or illustration to crisp pixel art, with palette and dither controls.', 'Image to pixels', 'Photo to sprite', '/assets/icons/convert.png', true, 8),
  ('utility', 'Utility', 'utility.html', '/assets/icons/utility.png', 'Reduce colors onto a palette or remove a background from an asset.', NULL, NULL, NULL, false, 9)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  file = EXCLUDED.file,
  icon = EXCLUDED.icon,
  description = EXCLUDED.description,
  dock_name = EXCLUDED.dock_name,
  dock_sub = EXCLUDED.dock_sub,
  dock_image = EXCLUDED.dock_image,
  dock_featured = EXCLUDED.dock_featured,
  sort_order = EXCLUDED.sort_order,
  active = true;

INSERT INTO ai.providers (slug, name, kind, base_url, docs_url) VALUES
  ('openai', 'OpenAI', 'openai', 'https://api.openai.com/v1', 'https://platform.openai.com/docs'),
  ('anthropic', 'Anthropic', 'anthropic', 'https://api.anthropic.com/v1', 'https://docs.anthropic.com'),
  ('openrouter', 'OpenRouter', 'openai', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/docs'),
  ('ollama', 'Ollama (local)', 'openai', 'http://127.0.0.1:11434/v1', 'https://ollama.com'),
  ('pixelforge', 'PixelForge Engine', 'pixelforge', 'http://127.0.0.1:8310', NULL)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO support.feature_flags (key, description, enabled, rollout_percent) VALUES
  ('desktop_client', 'Enable PixelForge desktop client downloads', true, 100),
  ('civitai_import', 'Allow importing Civitai checkpoints and LoRAs', true, 100),
  ('team_workspaces', 'Shared team workspaces', false, 25),
  ('public_profiles', 'Public creator profiles and follow graph', true, 100)
ON CONFLICT (key) DO NOTHING;

INSERT INTO support.settings (key, value, description) VALUES
  ('site.name', '"PixelForge"'::jsonb, 'Public product name'),
  ('site.tagline', '"Pixel art that looks hand-crafted. Made in seconds."'::jsonb, 'Homepage tagline'),
  ('home.hero_title', '"Pixel art that looks hand-crafted."'::jsonb, 'Homepage hero line one'),
  ('home.hero_accent', '"Made in seconds."'::jsonb, 'Homepage hero accent line'),
  ('home.hero_subtitle', '"Generate crisp characters, vivid worlds, items and icons from one prompt. Game-ready sprites powered by SDXL and our 6,079-asset pixel LoRA."'::jsonb, 'Homepage hero subtitle'),
  ('home.hero_note', '"Free plan includes 50 credits · No credit card required"'::jsonb, 'Homepage hero note'),
  ('home.pricing_intro', '"Every plan includes the full studio. Generation requires a signed-in account and uses one credit per image."'::jsonb, 'Homepage pricing intro'),
  ('home.pricing_note', '"Prices in USD. Paid plans are shown for comparison: this studio build does not process payments yet. Credits are enforced from your account plan, and the Starter plan includes 50 credits every month."'::jsonb, 'Homepage pricing note'),
  ('studio.default_provider', '"local"'::jsonb, 'Default generation provider'),
  ('studio.default_steps', '20'::jsonb, 'Default sampler steps'),
  ('studio.default_guidance', '6.5'::jsonb, 'Default CFG'),
  ('studio.max_gallery_items', '300'::jsonb, 'Max gallery entries per user'),
  ('billing.currency', '"USD"'::jsonb, 'Default currency')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, description = EXCLUDED.description;

INSERT INTO support.faq_entries (category, question, answer, sort_order) VALUES
  ('Studio', 'Do I need a powerful GPU?', 'No. Connect PixelLab Cloud with your own API key and generate from any browser, or run the PixelForge Engine on your own NVIDIA GPU when you want to use your hardware directly.', 1),
  ('Studio', 'Are sprites ready for my game?', 'Yes. Characters export as transparent PNGs with crisp pixel edges and flat colors at sizes from 16 to 128 px, and backgrounds export as full-frame PNG or JPG files.', 2),
  ('Models', 'Can I use my own Civitai models?', 'Yes. Search Civitai from the Civitai tab, save SDXL checkpoints and style LoRAs to your studio, then choose them in Character or Background.', 3),
  ('Account', 'How do web and desktop sync work?', 'Create a free account, open Device Sync from your account page and pair the PixelForge Desktop app with a one-time pairing code. Linked devices can pull provider keys, conversations and workspaces.', 4),
  ('Billing', 'Can I change my plan?', 'Paid plans are comparison tiers in this build and no payment checkout is enabled. Your account plan and credit limit are enforced from the database; contact the studio admin to change plans.', 5),
  ('Art', 'Who owns the art I make?', 'You keep the assets you create and can export them at any time. If you use a third-party Civitai model, that model license also applies.', 6)
ON CONFLICT (question) DO UPDATE SET
  category = EXCLUDED.category,
  answer = EXCLUDED.answer,
  sort_order = EXCLUDED.sort_order,
  published = true;

INSERT INTO community.badges (slug, name, description) VALUES
  ('founding-artist', 'Founding Artist', 'Joined during the PixelForge launch'),
  ('sprite-smith', 'Sprite Smith', 'Created 100 character sprites'),
  ('world-builder', 'World Builder', 'Created 50 backgrounds')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO community.announcements (title, body, level)
SELECT 'PixelForge launch', 'Accounts, cloud sync and the PixelForge desktop client are now available.', 'info'
WHERE NOT EXISTS (SELECT 1 FROM community.announcements WHERE title = 'PixelForge launch');
