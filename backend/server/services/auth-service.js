import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import { hashPassword, verifyPassword, sha256, randomToken, slugify } from './password.js';

export const SESSION_COOKIE = 'pf_session';
const SESSION_DAYS = 30;

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[key] = part.slice(index + 1).trim();
    }
  }
  return out;
}

function isSecureRequest(req) {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function setSessionCookie(req, res, token, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(req) || process.env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecureRequest(req) || process.env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    email: row.email,
    username: row.username,
    displayName: row.display_name || row.display_name,
    avatarUrl: row.avatar_url || null,
    role: row.role,
    status: row.status,
    emailVerified: Boolean(row.email_verified_at),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at || null,
  };
}

export async function createSession(req, res, userId) {
  const db = await getDb();
  const token = randomToken(32);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.query(
    `INSERT INTO identity.sessions (id, user_id, token_hash, ip_address, user_agent, expires_at, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [id, userId, sha256(token), req.ip || null, String(req.headers['user-agent'] || '').slice(0, 300), expiresAt],
  );
  setSessionCookie(req, res, token, SESSION_DAYS * 24 * 60 * 60);
  return { id, expiresAt };
}

export async function destroySession(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    const db = await getDb();
    await db.query('UPDATE identity.sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [sha256(token)]);
  }
  clearSessionCookie(req, res);
}

export async function getSessionUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const db = await getDb();
  const result = await db.query(
    `SELECT u.id, u.email, u.username, u.display_name, u.avatar_url, u.status, u.email_verified_at, u.created_at, u.last_login_at, r.name AS role
     FROM identity.sessions s
     JOIN identity.users u ON u.id = s.user_id
     JOIN identity.roles r ON r.id = u.role_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [sha256(token)],
  );
  if (!result.rows.length) return null;
  if (result.rows[0].status !== 'active') return null;
  db.query('UPDATE identity.sessions SET last_seen_at = now() WHERE token_hash = $1', [sha256(token)]).catch(() => undefined);
  return publicUser(result.rows[0]);
}

export async function attachUser(req, _res, next) {
  try {
    const authHeader = String(req.headers.authorization || '');
    const bearer = /^Bearer\s+(.+)$/i.exec(authHeader);
    if (bearer) {
      const resolved = await resolveApiKey(bearer[1].trim());
      if (resolved?.user) {
        req.user = resolved.user;
        req.apiKey = { id: resolved.keyId, scopes: resolved.scopes };
        req.authType = 'api_key';
        next();
        return;
      }
    }
    req.user = await getSessionUser(req);
    req.authType = req.user ? 'session' : null;
    next();
  } catch {
    req.user = null;
    next();
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

export async function logAudit(req, action, entityType = null, entityId = null, metadata = {}) {
  try {
    const db = await getDb();
    await db.query(
      `INSERT INTO identity.audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [req.user?.id || null, req.user?.role || null, action, entityType, entityId === null ? null : String(entityId), JSON.stringify(metadata || {}), req.ip || null],
    );
  } catch {
    // audit failures must never break the request
  }
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

export function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 8) return 'Password must be at least 8 characters.';
  if (value.length > 128) return 'Password is too long.';
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return 'Password must contain a letter and a number.';
  return null;
}

async function uniqueUsername(db, seed) {
  const base = slugify(seed).replace(/-/g, '_').slice(0, 24) || 'artist';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}_${crypto.randomInt(1000, 9999)}`;
    const exists = await db.query('SELECT 1 FROM identity.users WHERE username = $1', [candidate]);
    if (!exists.rows.length) return candidate;
  }
  return `${base}_${Date.now().toString(36)}`;
}

export async function registerUser({ email, password, displayName, username }) {
  const normalized = normalizeEmail(email);
  if (!validateEmail(normalized)) throw Object.assign(new Error('Enter a valid email address.'), { status: 400 });
  const passwordError = validatePassword(password);
  if (passwordError) throw Object.assign(new Error(passwordError), { status: 400 });

  const db = await getDb();
  const existing = await db.query('SELECT id FROM identity.users WHERE lower(email) = $1', [normalized]);
  if (existing.rows.length) throw Object.assign(new Error('An account with that email already exists.'), { status: 409 });

  const role = await db.query("SELECT id FROM identity.roles WHERE name = 'customer'");
  const name = String(displayName || '').trim().slice(0, 80) || normalized.split('@')[0];
  const handle = username
    ? await uniqueUsername(db, username)
    : await uniqueUsername(db, normalized.split('@')[0]);

  const created = await db.query(
    `INSERT INTO identity.users (email, username, password_hash, display_name, role_id, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, now()) RETURNING id, email, username, display_name, avatar_url, status, email_verified_at, created_at`,
    [normalized, handle, hashPassword(password), name, role.rows[0].id],
  );
  const userId = created.rows[0].id;
  await db.query('INSERT INTO identity.user_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  await db.query('INSERT INTO identity.user_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  await db.query(
    'INSERT INTO billing.credit_balances (user_id, balance, lifetime_earned) VALUES ($1, 50, 50) ON CONFLICT (user_id) DO NOTHING',
    [userId],
  );
  const plan = await db.query("SELECT id FROM billing.plans WHERE code = 'free'");
  if (plan.rows.length) {
    await db.query(
      `INSERT INTO billing.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
       VALUES ($1, $2, 'active', now(), now() + interval '30 days')`,
      [userId, plan.rows[0].id],
    );
  }
  await db.query(
    `INSERT INTO identity.notifications (user_id, type, title, body, link)
     VALUES ($1, 'welcome', 'Welcome to PixelForge', 'Your account is ready with 50 free credits.', 'account.html')`,
    [userId],
  );
  await db.query(
    `INSERT INTO community.user_badges (user_id, badge_id)
     SELECT $1, id FROM community.badges WHERE slug = 'founding-artist' ON CONFLICT DO NOTHING`,
    [userId],
  );
  return publicUser({ ...created.rows[0], role: 'customer' });
}

export async function authenticateUser(email, password, req) {
  const db = await getDb();
  const normalized = normalizeEmail(email);
  const result = await db.query(
    `SELECT u.id, u.email, u.username, u.password_hash, u.display_name, u.avatar_url, u.status, u.email_verified_at, u.created_at, u.last_login_at, r.name AS role
     FROM identity.users u JOIN identity.roles r ON r.id = u.role_id
     WHERE lower(u.email) = $1`,
    [normalized],
  );
  const row = result.rows[0];
  const ok = row ? verifyPassword(password, row.password_hash) : false;
  await db.query(
    'INSERT INTO identity.login_attempts (email, ip_address, success, user_agent) VALUES ($1, $2, $3, $4)',
    [normalized, req.ip || null, ok, String(req.headers['user-agent'] || '').slice(0, 300)],
  );
  if (!ok) throw Object.assign(new Error('Incorrect email or password.'), { status: 401 });
  if (row.status !== 'active') throw Object.assign(new Error('This account has been suspended. Contact support.'), { status: 403 });
  await db.query('UPDATE identity.users SET last_login_at = now() WHERE id = $1', [row.id]);
  return publicUser({ ...row, last_login_at: new Date().toISOString() });
}

export async function changePassword(userId, currentPassword, newPassword) {
  const passwordError = validatePassword(newPassword);
  if (passwordError) throw Object.assign(new Error(passwordError), { status: 400 });
  const db = await getDb();
  const result = await db.query('SELECT password_hash FROM identity.users WHERE id = $1', [userId]);
  if (!result.rows.length || !verifyPassword(currentPassword, result.rows[0].password_hash)) {
    throw Object.assign(new Error('Current password is incorrect.'), { status: 400 });
  }
  await db.query('UPDATE identity.users SET password_hash = $1, updated_at = now() WHERE id = $2', [hashPassword(newPassword), userId]);
}

export async function issueApiKey(userId, name, scopes = ['generate']) {
  const db = await getDb();
  const label = String(name || '').trim().slice(0, 80) || 'Default key';
  const token = `pf_live_${randomToken(24)}`;
  const prefix = token.slice(0, 12);
  const scopeList = Array.isArray(scopes) && scopes.length ? scopes : ['generate'];
  const result = await db.query(
    'INSERT INTO identity.api_keys (user_id, name, key_prefix, key_hash, scopes) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, key_prefix, scopes, created_at',
    [userId, label, prefix, sha256(token), scopeList],
  );
  return { key: token, record: result.rows[0] };
}

export async function resolveApiKey(rawKey) {
  if (!String(rawKey || '').startsWith('pf_live_')) return null;
  const db = await getDb();
  const result = await db.query(
    `SELECT k.id AS key_id, k.scopes, u.id, u.email, u.username, u.display_name, u.avatar_url, u.status, u.email_verified_at, u.created_at, r.name AS role
     FROM identity.api_keys k
     JOIN identity.users u ON u.id = k.user_id
     JOIN identity.roles r ON r.id = u.role_id
     WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now()) AND u.status = 'active'`,
    [sha256(rawKey)],
  );
  if (!result.rows.length) return null;
  db.query('UPDATE identity.api_keys SET last_used_at = now() WHERE id = $1', [result.rows[0].key_id]).catch(() => undefined);
  return { keyId: Number(result.rows[0].key_id), user: publicUser(result.rows[0]), scopes: result.rows[0].scopes || [] };
}
