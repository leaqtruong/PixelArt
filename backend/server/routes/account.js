import { Router } from 'express';
import { getDb } from '../db/index.js';
import { getAccountOverview } from '../services/account-service.js';
import { issueApiKey, logAudit, requireAuth } from '../services/auth-service.js';
import { encryptSecret } from '../services/crypto-box.js';

export const accountRouter = Router();

function fail(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

accountRouter.use('/account', requireAuth);

accountRouter.get('/account/overview', async (req, res) => {
  try {
    const account = await getAccountOverview(req.user);
    res.json({ account });
  } catch {
    fail(res, 500, 'overview_failed', 'Could not load account overview.');
  }
});

accountRouter.patch('/account/profile', async (req, res) => {
  try {
    const db = await getDb();
    const body = req.body || {};
    const displayName = String(body.displayName ?? '').trim().slice(0, 80);
    const username = String(body.username ?? '').trim().toLowerCase();
    if (username && !/^[a-z0-9_]{3,24}$/.test(username)) {
      return fail(res, 400, 'invalid_username', 'Username must be 3-24 characters: letters, numbers, underscore.');
    }
    if (username) {
      const taken = await db.query('SELECT id FROM identity.users WHERE username = $1 AND id <> $2', [username, req.user.id]);
      if (taken.rows.length) return fail(res, 409, 'username_taken', 'That username is already taken.');
    }
    const profileFields = {
      bio: String(body.bio ?? '').slice(0, 500),
      country: String(body.country ?? '').slice(0, 60),
      timezone: String(body.timezone ?? '').slice(0, 60),
      website: String(body.website ?? '').slice(0, 200),
      company: String(body.company ?? '').slice(0, 100),
      favorite_style: String(body.favoriteStyle ?? '').slice(0, 80),
    };
    await db.query(
      `UPDATE identity.users SET display_name = COALESCE(NULLIF($1, ''), display_name), username = COALESCE(NULLIF($2, ''), username), updated_at = now() WHERE id = $3`,
      [displayName, username, req.user.id],
    );
    await db.query(
      `INSERT INTO identity.user_profiles (user_id, bio, country, timezone, website, company, favorite_style, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (user_id) DO UPDATE SET bio = EXCLUDED.bio, country = EXCLUDED.country, timezone = EXCLUDED.timezone,
         website = EXCLUDED.website, company = EXCLUDED.company, favorite_style = EXCLUDED.favorite_style, updated_at = now()`,
      [req.user.id, profileFields.bio, profileFields.country, profileFields.timezone, profileFields.website, profileFields.company, profileFields.favorite_style],
    );
    await logAudit(req, 'account.profile_updated', 'user', req.user.id, {});
    res.json({ account: await getAccountOverview(req.user) });
  } catch {
    fail(res, 500, 'profile_failed', 'Could not update profile.');
  }
});

accountRouter.patch('/account/preferences', async (req, res) => {
  try {
    const db = await getDb();
    const body = req.body || {};
    const current = await db.query('SELECT * FROM identity.user_preferences WHERE user_id = $1', [req.user.id]);
    const base = current.rows[0] || {};
    const number = (value, fallback, min, max) => {
      const n = Number(value);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };
    const next = {
      theme: ['dark', 'light'].includes(body.theme) ? body.theme : (base.theme || 'dark'),
      language: String(body.language ?? base.language ?? 'en').slice(0, 8),
      defaultProvider: ['local', 'pixellab'].includes(body.defaultProvider) ? body.defaultProvider : (base.default_provider || 'local'),
      characterSize: number(body.defaultCharacterSize, Number(base.default_character_size || 256), 16, 512),
      bgWidth: number(body.defaultBackgroundWidth, Number(base.default_background_width || 256), 16, 512),
      bgHeight: number(body.defaultBackgroundHeight, Number(base.default_background_height || 144), 16, 512),
      steps: number(body.defaultSteps, Number(base.default_steps || 20), 1, 60),
      guidance: number(body.defaultGuidance, Number(base.default_guidance || 6.5), 1, 20),
      stylePreset: String(body.defaultStylePreset ?? base.default_style_preset ?? 'rpg').slice(0, 40),
      emailNotifications: body.emailNotifications === undefined ? Boolean(base.email_notifications ?? true) : Boolean(body.emailNotifications),
      marketingOptIn: body.marketingOptIn === undefined ? Boolean(base.marketing_opt_in ?? false) : Boolean(body.marketingOptIn),
    };
    const updated = await db.query(
      `INSERT INTO identity.user_preferences
        (user_id, theme, language, default_provider, default_character_size, default_background_width, default_background_height, default_steps, default_guidance, default_style_preset, email_notifications, marketing_opt_in, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now())
       ON CONFLICT (user_id) DO UPDATE SET
         theme = EXCLUDED.theme, language = EXCLUDED.language, default_provider = EXCLUDED.default_provider,
         default_character_size = EXCLUDED.default_character_size, default_background_width = EXCLUDED.default_background_width,
         default_background_height = EXCLUDED.default_background_height, default_steps = EXCLUDED.default_steps,
         default_guidance = EXCLUDED.default_guidance, default_style_preset = EXCLUDED.default_style_preset,
         email_notifications = EXCLUDED.email_notifications, marketing_opt_in = EXCLUDED.marketing_opt_in, updated_at = now()
       RETURNING *`,
      [req.user.id, next.theme, next.language, next.defaultProvider, next.characterSize, next.bgWidth, next.bgHeight, next.steps, next.guidance, next.stylePreset, next.emailNotifications, next.marketingOptIn],
    );
    await logAudit(req, 'account.preferences_updated', 'user', req.user.id, {});
    res.json({ preferences: updated.rows[0] });
  } catch {
    fail(res, 500, 'preferences_failed', 'Could not save preferences.');
  }
});

accountRouter.get('/account/generations', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const result = await db.query(
      `SELECT id, kind, provider, model, prompt, negative_prompt, width, height, steps, guidance, style_scale, palette, seed, status, duration_ms, error_message, created_at, completed_at
       FROM studio.generations WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [req.user.id, limit, offset],
    );
    res.json({ generations: result.rows });
  } catch {
    fail(res, 500, 'generations_failed', 'Could not load generations.');
  }
});

accountRouter.get('/account/assets', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const result = await db.query(
      'SELECT id, name, kind, file_url, thumb_url, width, height, prompt, model, provider, created_at FROM studio.assets WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2',
      [req.user.id, limit],
    );
    res.json({ assets: result.rows });
  } catch {
    fail(res, 500, 'assets_failed', 'Could not load assets.');
  }
});

accountRouter.get('/account/api-keys', async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.query(
      'SELECT id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at FROM identity.api_keys WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user.id],
    );
    res.json({ apiKeys: result.rows });
  } catch {
    fail(res, 500, 'api_keys_failed', 'Could not load API keys.');
  }
});

accountRouter.post('/account/api-keys', async (req, res) => {
  try {
    const { key, record } = await issueApiKey(req.user.id, req.body?.name);
    await logAudit(req, 'account.api_key_created', 'api_key', record.id, { name: record.name });
    res.status(201).json({ key, record });
  } catch {
    fail(res, 500, 'api_key_create_failed', 'Could not create the API key.');
  }
});

accountRouter.delete('/account/api-keys/:id', async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    const result = await db.query(
      'UPDATE identity.api_keys SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id',
      [id, req.user.id],
    );
    if (!result.rows.length) return fail(res, 404, 'not_found', 'API key not found.');
    await logAudit(req, 'account.api_key_revoked', 'api_key', id, {});
    res.json({ ok: true });
  } catch {
    fail(res, 500, 'api_key_revoke_failed', 'Could not revoke the API key.');
  }
});

accountRouter.post('/account/notifications/:id/read', async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    await db.query('UPDATE identity.notifications SET read_at = now() WHERE id = $1 AND user_id = $2', [id, req.user.id]);
    res.json({ ok: true });
  } catch {
    fail(res, 500, 'notification_failed', 'Could not update notification.');
  }
});

accountRouter.post('/account/notifications/read-all', async (req, res) => {
  try {
    const db = await getDb();
    await db.query('UPDATE identity.notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    res.json({ ok: true });
  } catch {
    fail(res, 500, 'notification_failed', 'Could not update notifications.');
  }
});

accountRouter.get('/account/ai-credentials', async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.query(
      `SELECT c.id, pr.slug AS provider, pr.name AS provider_name, c.label, c.key_hint, c.base_url_override, c.default_model, c.last_tested_at, c.created_at
       FROM ai.provider_credentials c JOIN ai.providers pr ON pr.id = c.provider_id WHERE c.user_id = $1 ORDER BY c.created_at DESC`,
      [req.user.id],
    );
    res.json({ credentials: result.rows });
  } catch {
    fail(res, 500, 'credentials_failed', 'Could not load AI credentials.');
  }
});

accountRouter.post('/account/ai-credentials', async (req, res) => {
  try {
    const { providerSlug, label, apiKey, baseUrlOverride, defaultModel } = req.body || {};
    if (!apiKey || String(apiKey).trim().length < 8) return fail(res, 400, 'missing_key', 'Enter a valid provider API key.');
    const db = await getDb();
    const provider = await db.query('SELECT id, slug FROM ai.providers WHERE slug = $1', [String(providerSlug || 'openai')]);
    if (!provider.rows.length) return fail(res, 400, 'unknown_provider', 'Unknown AI provider.');
    const raw = String(apiKey).trim();
    const hint = raw.length <= 4 ? '••••' : `${raw.slice(0, 3)}…${raw.slice(-4)}`;
    const inserted = await db.query(
      `INSERT INTO ai.provider_credentials (user_id, provider_id, label, encrypted_key, key_hint, base_url_override, default_model)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, label, key_hint, base_url_override, default_model, created_at`,
      [req.user.id, provider.rows[0].id, String(label || provider.rows[0].slug).slice(0, 80), encryptSecret(raw), hint, String(baseUrlOverride || '').trim() || null, String(defaultModel || '').trim() || null],
    );
    await logAudit(req, 'account.ai_credential_added', 'provider_credential', inserted.rows[0].id, { provider: provider.rows[0].slug });
    res.status(201).json({ credential: { ...inserted.rows[0], provider: provider.rows[0].slug } });
  } catch {
    fail(res, 500, 'credential_save_failed', 'Could not save the AI credential.');
  }
});

accountRouter.delete('/account/ai-credentials/:id', async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.query('DELETE FROM ai.provider_credentials WHERE id = $1 AND user_id = $2 RETURNING id', [Number(req.params.id), req.user.id]);
    if (!result.rows.length) return fail(res, 404, 'not_found', 'Credential not found.');
    await logAudit(req, 'account.ai_credential_removed', 'provider_credential', req.params.id, {});
    res.json({ ok: true });
  } catch {
    fail(res, 500, 'credential_delete_failed', 'Could not remove the credential.');
  }
});
