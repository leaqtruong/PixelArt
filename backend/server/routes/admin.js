import { Router } from 'express';
import { dbInfo, getDb } from '../db/index.js';
import { logAudit, requireAdmin } from '../services/auth-service.js';

export const adminRouter = Router();

function fail(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

adminRouter.use('/admin', requireAdmin);

adminRouter.get('/admin/overview', async (req, res) => {
  try {
    const db = await getDb();
    const [users, generations, assets, revenue, subs, tickets, audit, signups, gensByDay, gensByKind, models, contact, logins] = await Promise.all([
      db.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS new_7d FROM identity.users`),
      db.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'completed')::int AS completed, count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS last_24h FROM studio.generations`),
      db.query('SELECT count(*)::int AS total FROM studio.assets'),
      db.query("SELECT COALESCE(sum(total_cents), 0)::int AS cents FROM billing.invoices WHERE status = 'paid'"),
      db.query("SELECT count(*)::int AS active FROM billing.subscriptions WHERE status = 'active'"),
      db.query("SELECT count(*)::int AS open FROM support.tickets WHERE status IN ('open', 'pending')"),
      db.query(
        `SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata, a.created_at, u.email AS actor_email
         FROM identity.audit_logs a LEFT JOIN identity.users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 12`,
      ),
      db.query(
        `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS count
         FROM identity.users WHERE created_at > now() - interval '14 days' GROUP BY 1 ORDER BY 1`,
      ),
      db.query(
        `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS count
         FROM studio.generations WHERE created_at > now() - interval '14 days' GROUP BY 1 ORDER BY 1`,
      ),
      db.query('SELECT kind, count(*)::int AS count FROM studio.generations GROUP BY kind ORDER BY count DESC'),
      db.query('SELECT id, name, version, kind, base_model, active, created_at FROM studio.model_versions ORDER BY created_at DESC'),
      db.query("SELECT count(*)::int AS new FROM support.contact_messages WHERE status = 'new'"),
      db.query(
        `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS total, count(*) FILTER (WHERE success)::int AS ok
         FROM identity.login_attempts WHERE created_at > now() - interval '7 days' GROUP BY 1 ORDER BY 1`,
      ),
    ]);
    const info = await dbInfo();
    res.json({
      db: info,
      stats: {
        users: users.rows[0],
        generations: generations.rows[0],
        assets: assets.rows[0].total,
        revenueCents: revenue.rows[0].cents,
        activeSubscriptions: subs.rows[0].active,
        openTickets: tickets.rows[0].open,
        newContactMessages: contact.rows[0].new,
      },
      signupsByDay: signups.rows,
      generationsByDay: gensByDay.rows,
      generationsByKind: gensByKind.rows,
      models: models.rows,
      recentAudit: audit.rows,
      loginActivity: logins.rows,
    });
  } catch (error) {
    fail(res, 500, 'admin_overview_failed', 'Could not load admin overview.');
  }
});

adminRouter.get('/admin/users', async (req, res) => {
  try {
    const db = await getDb();
    const search = String(req.query.query || '').trim().slice(0, 80);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const result = await db.query(
      `SELECT u.id, u.email, u.username, u.display_name, u.status, u.email_verified_at, u.last_login_at, u.created_at, r.name AS role,
              (SELECT count(*)::int FROM studio.generations g WHERE g.user_id = u.id) AS generations,
              (SELECT count(*)::int FROM studio.assets a WHERE a.user_id = u.id) AS assets,
              COALESCE((SELECT balance FROM billing.credit_balances cb WHERE cb.user_id = u.id), 0) AS credits,
              (SELECT pl.name FROM billing.subscriptions s JOIN billing.plans pl ON pl.id = s.plan_id
               WHERE s.user_id = u.id ORDER BY (s.status = 'active') DESC, s.created_at DESC LIMIT 1) AS plan
       FROM identity.users u JOIN identity.roles r ON r.id = u.role_id
       WHERE ($1 = '' OR u.email ILIKE '%' || $1 || '%' OR COALESCE(u.username, '') ILIKE '%' || $1 || '%' OR COALESCE(u.display_name, '') ILIKE '%' || $1 || '%')
       ORDER BY u.created_at DESC LIMIT $2 OFFSET $3`,
      [search, limit, offset],
    );
    const total = await db.query(
      `SELECT count(*)::int AS total FROM identity.users u
       WHERE ($1 = '' OR u.email ILIKE '%' || $1 || '%' OR COALESCE(u.username, '') ILIKE '%' || $1 || '%' OR COALESCE(u.display_name, '') ILIKE '%' || $1 || '%')`,
      [search],
    );
    res.json({ users: result.rows, total: total.rows[0].total });
  } catch {
    fail(res, 500, 'admin_users_failed', 'Could not load users.');
  }
});

adminRouter.patch('/admin/users/:id', async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    const { status, role, displayName } = req.body || {};
    const target = await db.query('SELECT u.id, u.email, r.name AS role FROM identity.users u JOIN identity.roles r ON r.id = u.role_id WHERE u.id = $1', [id]);
    if (!target.rows.length) return fail(res, 404, 'not_found', 'User not found.');
    if (id === req.user.id && ((status && status !== 'active') || (role && role !== 'admin'))) {
      return fail(res, 400, 'self_lockout', 'You cannot suspend or demote your own admin account.');
    }
    if (status && ['active', 'suspended', 'deleted'].includes(status)) {
      await db.query('UPDATE identity.users SET status = $1, updated_at = now() WHERE id = $2', [status, id]);
      if (status !== 'active') await db.query('UPDATE identity.sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
    }
    if (role) {
      const roleRow = await db.query('SELECT id, name FROM identity.roles WHERE name = $1', [String(role)]);
      if (!roleRow.rows.length) return fail(res, 400, 'invalid_role', 'Unknown role.');
      await db.query('UPDATE identity.users SET role_id = $1, updated_at = now() WHERE id = $2', [roleRow.rows[0].id, id]);
    }
    if (displayName !== undefined) {
      await db.query('UPDATE identity.users SET display_name = $1, updated_at = now() WHERE id = $2', [String(displayName).trim().slice(0, 80), id]);
    }
    await logAudit(req, 'admin.user_updated', 'user', id, { status, role, targetEmail: target.rows[0].email });
    const updated = await db.query('SELECT u.id, u.email, u.username, u.display_name, u.status, r.name AS role FROM identity.users u JOIN identity.roles r ON r.id = u.role_id WHERE u.id = $1', [id]);
    res.json({ user: updated.rows[0] });
  } catch {
    fail(res, 500, 'admin_user_update_failed', 'Could not update user.');
  }
});

adminRouter.get('/admin/generations', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 80));
    const result = await db.query(
      `SELECT g.id, g.kind, g.provider, g.model, g.prompt, g.width, g.height, g.steps, g.status, g.duration_ms, g.created_at,
              u.email AS user_email, u.id AS user_id
       FROM studio.generations g LEFT JOIN identity.users u ON u.id = g.user_id
       ORDER BY g.created_at DESC LIMIT $1`,
      [limit],
    );
    res.json({ generations: result.rows });
  } catch {
    fail(res, 500, 'admin_generations_failed', 'Could not load generations.');
  }
});

adminRouter.get('/admin/models', async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.query('SELECT * FROM studio.model_versions ORDER BY created_at DESC');
    res.json({ models: result.rows });
  } catch {
    fail(res, 500, 'admin_models_failed', 'Could not load models.');
  }
});

adminRouter.post('/admin/models', async (req, res) => {
  try {
    const db = await getDb();
    const { name, version, kind, baseModel, filePath, notes, active } = req.body || {};
    if (!name || !version) return fail(res, 400, 'missing_fields', 'Name and version are required.');
    const kindValue = ['lora', 'checkpoint', 'vae', 'embedding'].includes(kind) ? kind : 'lora';
    if (active) await db.query('UPDATE studio.model_versions SET active = false WHERE kind = $1', [kindValue]);
    const inserted = await db.query(
      `INSERT INTO studio.model_versions (name, version, kind, base_model, file_path, notes, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [String(name).slice(0, 120), String(version).slice(0, 40), kindValue, String(baseModel || '').slice(0, 200) || null, String(filePath || '').slice(0, 300) || null, String(notes || '').slice(0, 500) || null, Boolean(active)],
    );
    await logAudit(req, 'admin.model_created', 'model_version', inserted.rows[0].id, { name, version, active: Boolean(active) });
    res.status(201).json({ model: inserted.rows[0] });
  } catch {
    fail(res, 500, 'admin_model_create_failed', 'Could not create model.');
  }
});

adminRouter.patch('/admin/models/:id', async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    const existing = await db.query('SELECT * FROM studio.model_versions WHERE id = $1', [id]);
    if (!existing.rows.length) return fail(res, 404, 'not_found', 'Model not found.');
    const { active, notes } = req.body || {};
    if (active === true) {
      await db.query('UPDATE studio.model_versions SET active = false WHERE kind = $1 AND id <> $2', [existing.rows[0].kind, id]);
      await db.query('UPDATE studio.model_versions SET active = true WHERE id = $1', [id]);
    } else if (active === false) {
      await db.query('UPDATE studio.model_versions SET active = false WHERE id = $1', [id]);
    }
    if (notes !== undefined) {
      await db.query('UPDATE studio.model_versions SET notes = $1 WHERE id = $2', [String(notes).slice(0, 500), id]);
    }
    await logAudit(req, 'admin.model_updated', 'model_version', id, { active, notes });
    const updated = await db.query('SELECT * FROM studio.model_versions WHERE id = $1', [id]);
    res.json({ model: updated.rows[0] });
  } catch {
    fail(res, 500, 'admin_model_update_failed', 'Could not update model.');
  }
});

adminRouter.get('/admin/feature-flags', async (req, res) => {
  try {
    const db = await getDb();
    res.json({ flags: (await db.query('SELECT * FROM support.feature_flags ORDER BY key')).rows });
  } catch {
    fail(res, 500, 'flags_failed', 'Could not load feature flags.');
  }
});

adminRouter.patch('/admin/feature-flags/:key', async (req, res) => {
  try {
    const db = await getDb();
    const key = String(req.params.key);
    const existing = await db.query('SELECT * FROM support.feature_flags WHERE key = $1', [key]);
    if (!existing.rows.length) return fail(res, 404, 'not_found', 'Feature flag not found.');
    const enabled = req.body?.enabled === undefined ? existing.rows[0].enabled : Boolean(req.body.enabled);
    const rollout = req.body?.rolloutPercent === undefined ? existing.rows[0].rollout_percent : Math.min(100, Math.max(0, Number(req.body.rolloutPercent) || 0));
    await db.query('UPDATE support.feature_flags SET enabled = $1, rollout_percent = $2, updated_at = now() WHERE key = $3', [enabled, rollout, key]);
    await logAudit(req, 'admin.feature_flag_updated', 'feature_flag', key, { enabled, rolloutPercent: rollout });
    res.json({ flag: (await db.query('SELECT * FROM support.feature_flags WHERE key = $1', [key])).rows[0] });
  } catch {
    fail(res, 500, 'flag_update_failed', 'Could not update feature flag.');
  }
});

adminRouter.get('/admin/audit', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const result = await db.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata, a.ip_address, a.created_at, a.actor_role, u.email AS actor_email
       FROM identity.audit_logs a LEFT JOIN identity.users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT $1`,
      [limit],
    );
    res.json({ entries: result.rows });
  } catch {
    fail(res, 500, 'audit_failed', 'Could not load audit log.');
  }
});

adminRouter.get('/admin/tickets', async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.query(
      `SELECT t.id, t.subject, t.status, t.priority, t.category, t.created_at, t.updated_at, u.email AS user_email,
              (SELECT count(*)::int FROM support.ticket_messages m WHERE m.ticket_id = t.id) AS messages
       FROM support.tickets t LEFT JOIN identity.users u ON u.id = t.user_id ORDER BY t.created_at DESC LIMIT 100`,
    );
    res.json({ tickets: result.rows });
  } catch {
    fail(res, 500, 'tickets_failed', 'Could not load tickets.');
  }
});

adminRouter.patch('/admin/tickets/:id', async (req, res) => {
  try {
    const db = await getDb();
    const id = Number(req.params.id);
    const status = ['open', 'pending', 'resolved', 'closed'].includes(req.body?.status) ? req.body.status : null;
    const priority = ['low', 'normal', 'high', 'urgent'].includes(req.body?.priority) ? req.body.priority : null;
    if (!status && !priority) return fail(res, 400, 'invalid_update', 'Provide a valid status or priority.');
    await db.query(
      'UPDATE support.tickets SET status = COALESCE($1, status), priority = COALESCE($2, priority), updated_at = now() WHERE id = $3',
      [status, priority, id],
    );
    await logAudit(req, 'admin.ticket_updated', 'ticket', id, { status, priority });
    res.json({ ok: true });
  } catch {
    fail(res, 500, 'ticket_update_failed', 'Could not update ticket.');
  }
});

adminRouter.get('/admin/db', async (req, res) => {
  try {
    const db = await getDb();
    const info = await dbInfo();
    const tables = await db.query(
      `SELECT table_schema AS schema, table_name AS table FROM information_schema.tables
       WHERE table_schema IN ('identity','billing','studio','training','ai','community','support','analytics')
       ORDER BY table_schema, table_name`,
    );
    const grouped = {};
    for (const row of tables.rows) {
      grouped[row.schema] = grouped[row.schema] || [];
      grouped[row.schema].push(row.table);
    }
    res.json({ db: info, tables: grouped });
  } catch {
    fail(res, 500, 'db_info_failed', 'Could not read database info.');
  }
});

adminRouter.get('/admin/plans', async (req, res) => {
  try {
    const db = await getDb();
    res.json({ plans: (await db.query('SELECT * FROM billing.plans ORDER BY price_cents')).rows });
  } catch {
    fail(res, 500, 'plans_failed', 'Could not load plans.');
  }
});
