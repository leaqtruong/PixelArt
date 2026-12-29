import { Router } from 'express';
import { getDb } from '../db/index.js';
import {
  attachUser,
  authenticateUser,
  changePassword,
  createSession,
  destroySession,
  logAudit,
  registerUser,
  requireAuth,
  publicUser,
  SESSION_COOKIE,
  validatePassword,
} from '../services/auth-service.js';
import { getAccountOverview } from '../services/account-service.js';
import { randomToken, sha256, verifyPassword, hashPassword } from '../services/password.js';
import { createLogger } from '../logger.js';

const log = createLogger('auth');
export const authRouter = Router();

const rateBuckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

function fail(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

authRouter.use(attachUser);

authRouter.post('/auth/register', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!rateLimit(`register:${ip}`, 12, 15 * 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many sign-up attempts. Try again later.');
  try {
    const { email, password, displayName, username } = req.body || {};
    const user = await registerUser({ email, password, displayName, username });
    await createSession(req, res, user.id);
    req.user = user;
    await logAudit(req, 'auth.register', 'user', user.id, { email: user.email });
    const overview = await getAccountOverview(user);
    return res.status(201).json({ user, account: overview });
  } catch (error) {
    return fail(res, error.status || 500, error.code || 'register_failed', error.status ? error.message : 'Could not create the account.');
  }
});

authRouter.post('/auth/login', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!rateLimit(`login:${ip}`, 30, 15 * 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many login attempts. Try again later.');
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return fail(res, 400, 'missing_credentials', 'Email and password are required.');
    const user = await authenticateUser(email, password, req);
    await createSession(req, res, user.id);
    req.user = user;
    await logAudit(req, 'auth.login', 'user', user.id, {});
    const overview = await getAccountOverview(user);
    return res.json({ user, account: overview });
  } catch (error) {
    return fail(res, error.status || 401, 'login_failed', error.status ? error.message : 'Incorrect email or password.');
  }
});

authRouter.post('/auth/logout', async (req, res) => {
  try {
    if (req.user) await logAudit(req, 'auth.logout', 'user', req.user.id, {});
    await destroySession(req, res);
    return res.json({ ok: true });
  } catch {
    return res.json({ ok: true });
  }
});

authRouter.get('/auth/me', async (req, res) => {
  if (!req.user) {
    const cookies = String(req.headers.cookie || '');
    const hasCookie = cookies.includes(`${SESSION_COOKIE}=`);
    return res.json({ user: null, account: null, staleSession: hasCookie });
  }
  try {
    const account = await getAccountOverview(req.user);
    return res.json({ user: req.user, account });
  } catch (error) {
    return fail(res, 500, 'account_failed', 'Could not load account.');
  }
});

authRouter.post('/auth/forgot-password', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!rateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many requests. Try again later.');
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const db = await getDb();
    const user = await db.query('SELECT id, email FROM identity.users WHERE lower(email) = $1', [email]);
    if (user.rows.length) {
      const token = randomToken(24);
      await db.query(
        `INSERT INTO identity.password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
        [user.rows[0].id, sha256(token)],
      );
      log.info(`Password reset requested for ${email}. Reset token (dev): ${token}`);
    }
    return res.json({ ok: true, message: 'If an account exists for that email, reset instructions have been created.' });
  } catch {
    return res.json({ ok: true, message: 'If an account exists for that email, reset instructions have been created.' });
  }
});

authRouter.post('/auth/reset-password', async (req, res) => {
  try {
    const { token, password } = req.body || {};
    if (!token) return fail(res, 400, 'token_required', 'A reset token is required.');
    const passwordError = validatePassword(password);
    if (passwordError) return fail(res, 400, 'weak_password', passwordError);
    const db = await getDb();
    const tokenHash = sha256(token);
    const found = await db.query(
      'SELECT id, user_id FROM identity.password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1',
      [tokenHash],
    );
    if (!found.rows.length) return fail(res, 400, 'invalid_token', 'This reset link is invalid or has expired.');
    const userId = found.rows[0].user_id;
    await db.query('UPDATE identity.users SET password_hash = $1, updated_at = now() WHERE id = $2', [hashPassword(password), userId]);
    await db.query('UPDATE identity.password_resets SET used_at = now() WHERE id = $1', [found.rows[0].id]);
    await db.query('UPDATE identity.sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    return res.json({ ok: true });
  } catch {
    return fail(res, 500, 'reset_failed', 'Could not reset the password.');
  }
});

authRouter.post('/auth/change-password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    await changePassword(req.user.id, currentPassword, newPassword);
    await logAudit(req, 'auth.change_password', 'user', req.user.id, {});
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, error.status || 500, 'password_change_failed', error.status ? error.message : 'Could not change the password.');
  }
});

export { publicUser };
