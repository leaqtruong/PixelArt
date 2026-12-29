import { getDb } from '../db/index.js';

export async function getAccountOverview(user) {
  const db = await getDb();
  const userId = user.id;

  const [profileResult, planResult, creditsResult, countsResult, generationsResult, keysResult, notificationsResult, invoicesResult, creditTxResult, badgesResult, aiKeysResult, usageResult, prefsResult] = await Promise.all([
    db.query(
      `SELECT u.id, u.email, u.username, u.display_name, u.avatar_url, u.created_at, u.last_login_at,
              r.name AS role, p.bio, p.country, p.timezone, p.website, p.company, p.favorite_style
       FROM identity.users u
       JOIN identity.roles r ON r.id = u.role_id
       LEFT JOIN identity.user_profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [userId],
    ),
    db.query(
      `SELECT pl.code, pl.name, pl.price_cents, pl.currency, pl.interval, pl.generation_quota, pl.max_loras, pl.max_resolution, pl.features,
              s.status, s.current_period_start, s.current_period_end, s.cancel_at
       FROM billing.subscriptions s JOIN billing.plans pl ON pl.id = s.plan_id
       WHERE s.user_id = $1 ORDER BY (s.status = 'active') DESC, s.created_at DESC LIMIT 1`,
      [userId],
    ),
    db.query('SELECT balance, lifetime_earned, lifetime_spent FROM billing.credit_balances WHERE user_id = $1', [userId]),
    db.query(
      `SELECT
         (SELECT count(*)::int FROM studio.generations WHERE user_id = $1) AS generations,
         (SELECT count(*)::int FROM studio.assets WHERE user_id = $1) AS assets,
         (SELECT count(*)::int FROM identity.api_keys WHERE user_id = $1 AND revoked_at IS NULL) AS api_keys,
         (SELECT count(*)::int FROM identity.notifications WHERE user_id = $1 AND read_at IS NULL) AS unread_notifications`,
      [userId],
    ),
    db.query(
      `SELECT id, kind, provider, model, prompt, width, height, steps, guidance, palette, seed, status, duration_ms, created_at, completed_at
       FROM studio.generations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 12`,
      [userId],
    ),
    db.query(
      `SELECT id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at
       FROM identity.api_keys WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId],
    ),
    db.query(
      'SELECT id, type, title, body, link, read_at, created_at FROM identity.notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 15',
      [userId],
    ),
    db.query(
      `SELECT i.id, i.number, i.status, i.total_cents, i.currency, i.issued_at, i.paid_at
       FROM billing.invoices i WHERE i.user_id = $1 ORDER BY i.created_at DESC LIMIT 8`,
      [userId],
    ),
    db.query(
      'SELECT id, amount, kind, reason, created_at FROM billing.credit_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 12',
      [userId],
    ),
    db.query(
      `SELECT b.slug, b.name, b.description, ub.awarded_at FROM community.user_badges ub JOIN community.badges b ON b.id = ub.badge_id WHERE ub.user_id = $1`,
      [userId],
    ),
    db.query(
      `SELECT c.id, pr.slug AS provider, pr.name AS provider_name, c.label, c.key_hint, c.base_url_override, c.default_model, c.last_tested_at, c.created_at
       FROM ai.provider_credentials c JOIN ai.providers pr ON pr.id = c.provider_id WHERE c.user_id = $1 ORDER BY c.created_at DESC`,
      [userId],
    ),
    db.query(
      `SELECT kind, count(*)::int AS count FROM studio.generations WHERE user_id = $1 GROUP BY kind ORDER BY count DESC`,
      [userId],
    ),
    db.query('SELECT * FROM identity.user_preferences WHERE user_id = $1', [userId]),
  ]);

  const profile = profileResult.rows[0] || {};
  const counts = countsResult.rows[0] || {};

  return {
    user: {
      ...user,
      displayName: profile.display_name || user.displayName,
      username: profile.username || user.username,
      avatarUrl: profile.avatar_url || user.avatarUrl || null,
      bio: profile.bio || '',
      country: profile.country || '',
      timezone: profile.timezone || '',
      website: profile.website || '',
      company: profile.company || '',
      favoriteStyle: profile.favorite_style || '',
      lastLoginAt: profile.last_login_at || user.lastLoginAt,
      createdAt: profile.created_at || user.createdAt,
    },
    preferences: prefsResult.rows[0] || { theme: 'dark', language: 'en', default_provider: 'local' },
    plan: planResult.rows[0] || null,
    credits: creditsResult.rows[0] || { balance: 0, lifetime_earned: 0, lifetime_spent: 0 },
    counts: {
      generations: Number(counts.generations || 0),
      assets: Number(counts.assets || 0),
      apiKeys: Number(counts.api_keys || 0),
      unreadNotifications: Number(counts.unread_notifications || 0),
    },
    recentGenerations: generationsResult.rows.map((g) => ({
      id: g.id,
      kind: g.kind,
      provider: g.provider,
      model: g.model,
      prompt: g.prompt,
      width: g.width,
      height: g.height,
      steps: g.steps,
      guidance: g.guidance === null ? null : Number(g.guidance),
      palette: g.palette,
      status: g.status,
      durationMs: g.duration_ms,
      createdAt: g.created_at,
      completedAt: g.completed_at,
    })),
    apiKeys: keysResult.rows.map((k) => ({
      id: Number(k.id),
      name: k.name,
      prefix: k.key_prefix,
      scopes: k.scopes || [],
      lastUsedAt: k.last_used_at,
      revokedAt: k.revoked_at,
      createdAt: k.created_at,
    })),
    notifications: notificationsResult.rows.map((n) => ({
      id: Number(n.id), type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at,
    })),
    invoices: invoicesResult.rows,
    creditTransactions: creditTxResult.rows,
    badges: badgesResult.rows,
    aiCredentials: aiKeysResult.rows.map((c) => ({
      id: Number(c.id),
      provider: c.provider,
      providerName: c.provider_name,
      label: c.label,
      keyHint: c.key_hint,
      baseUrlOverride: c.base_url_override,
      defaultModel: c.default_model,
      lastTestedAt: c.last_tested_at,
      createdAt: c.created_at,
    })),
    usageByKind: usageResult.rows.map((r) => ({ kind: r.kind, count: Number(r.count) })),
  };
}
