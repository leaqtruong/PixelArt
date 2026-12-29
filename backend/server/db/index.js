import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { ROOT_DIR } from '../config.js';
import { hashPassword } from '../services/password.js';
import { createLogger } from '../logger.js';

const log = createLogger('database');
const SCHEMA_FILE = path.join(ROOT_DIR, 'database', 'schema.sql');
const LOCAL_DB_DIR = path.join(ROOT_DIR, 'data', 'pixelforge-db');

const DEFAULT_ADMIN = {
  email: process.env.ADMIN_EMAIL || 'admin@pixelforge.studio',
  username: 'admin',
  password: String(process.env.ADMIN_PASSWORD || '').trim(),
  displayName: 'PixelForge Admin',
  role: 'admin',
};

const DEFAULT_DEMO = {
  email: process.env.DEMO_EMAIL || 'demo@pixelforge.studio',
  username: 'demo',
  password: String(process.env.DEMO_PASSWORD || '').trim(),
  displayName: 'Demo Artist',
  role: 'customer',
};

function assertSeedCredentials() {
  const required = [
    ['ADMIN_PASSWORD', DEFAULT_ADMIN.password, 12],
    ['DEMO_PASSWORD', DEFAULT_DEMO.password, 8],
  ];
  for (const [name, value, minimum] of required) {
    if (!value || /^change-me/i.test(value) || value.length < minimum) {
      throw new Error(`${name} must be set in .env to a real password of at least ${minimum} characters (not the placeholder).`);
    }
  }
}

export const DEMO_CREDENTIALS = {
  admin: { email: DEFAULT_ADMIN.email, password: DEFAULT_ADMIN.password },
  customer: { email: DEFAULT_DEMO.email, password: DEFAULT_DEMO.password },
};

const DB_SCHEMAS = ['identity', 'billing', 'studio', 'training', 'ai', 'community', 'support', 'analytics'];

let dbPromise = null;
let dbKind = 'pglite';

function createClient() {
  const url = String(process.env.DATABASE_URL || '').trim();
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    dbKind = 'postgres';
    const ssl = /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false };
    const pool = new pg.Pool({ connectionString: url, ssl, max: 10 });
    return {
      kind: 'postgres',
      driver: pool,
      query: (text, params = []) => pool.query(text, params),
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
    };
  }
  return createPgliteClient();
}

function createPgliteClient() {
  dbKind = 'pglite';
  fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  const pglite = new PGlite(LOCAL_DB_DIR);
  return {
    kind: 'pglite',
    driver: pglite,
    query: (text, params = []) => pglite.query(text, params),
    exec: (sql) => pglite.exec(sql),
    close: () => pglite.close(),
  };
}

async function createClientWithFallback() {
  const url = String(process.env.DATABASE_URL || '').trim();
  const wantsPostgres = url.startsWith('postgres://') || url.startsWith('postgresql://');
  if (!wantsPostgres) return createPgliteClient();
  const client = createClient();
  try {
    await client.query('SELECT 1');
    return client;
  } catch (error) {
    try { await client.close(); } catch { /* ignore */ }
    throw new Error(`PostgreSQL is configured in DATABASE_URL but unreachable (${error.message}). Start it with Build.exe or scripts/start-postgres.ps1.`);
  }
}

async function tableExists(client, table) {
  try {
    const result = await client.query('SELECT to_regclass($1) AS reg', [table]);
    return Boolean(result.rows[0]?.reg);
  } catch {
    return false;
  }
}

async function applySchema(client) {
  const hasSchema = await tableExists(client, 'identity.roles');
  if (hasSchema) return false;
  const sql = fs.readFileSync(SCHEMA_FILE, 'utf8');
  await client.exec(sql);
  return true;
}

async function ensureSeedUser(client, spec, credits = 50) {
  const existing = await client.query('SELECT id FROM identity.users WHERE email = $1', [spec.email]);
  if (existing.rows.length) return existing.rows[0].id;

  const roleRow = await client.query('SELECT id FROM identity.roles WHERE name = $1', [spec.role]);
  if (!roleRow.rows.length) throw new Error(`Missing role ${spec.role}`);
  const inserted = await client.query(
    `INSERT INTO identity.users (email, username, password_hash, display_name, role_id, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
    [spec.email, spec.username, hashPassword(spec.password), spec.displayName, roleRow.rows[0].id],
  );
  const userId = inserted.rows[0].id;
  await client.query('INSERT INTO identity.user_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  await client.query('INSERT INTO identity.user_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  await client.query(
    `INSERT INTO billing.credit_balances (user_id, balance, lifetime_earned)
     VALUES ($1, $2, $2) ON CONFLICT (user_id) DO NOTHING`,
    [userId, credits],
  );
  const plan = await client.query("SELECT id FROM billing.plans WHERE code = 'free'");
  if (plan.rows.length) {
    await client.query(
      `INSERT INTO billing.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
       VALUES ($1, $2, 'active', now(), now() + interval '30 days')`,
      [userId, plan.rows[0].id],
    );
  }
  return userId;
}

async function seedModels(client) {
  const models = [
    ['PixelForge Pixel LoRA', 'v5', 'lora', 'stabilityai/stable-diffusion-xl-base-1.0', 'training/output/lora_real_v5', true, 'Trained on 6,079 CC0 assets (sprites, backgrounds, UI, icons).'],
    ['PixelForge Pixel LoRA', 'v2', 'lora', 'stabilityai/stable-diffusion-xl-base-1.0', 'training/output/lora_real_v2', false, 'Former champion; 5,034 sprites.'],
    ['PixelForge Pixel LoRA', 'v4', 'lora', 'stabilityai/stable-diffusion-xl-base-1.0', 'training/output/lora_real_v4', false, 'Crisp-caption experiment; not promoted.'],
    ['PixelForge Pixel LoRA', 'v6', 'lora', 'stabilityai/stable-diffusion-xl-base-1.0', 'training/output/lora_real_v6', false, 'Min-SNR + noise-offset run on 6,774 assets, 1,500 steps; evaluated, not promoted (v5 remains active).'],
  ];
  for (const [name, version, kind, base, filePath, active, notes] of models) {
    const exists = await client.query(
      'SELECT id FROM studio.model_versions WHERE name = $1 AND version = $2',
      [name, version],
    );
    if (!exists.rows.length) {
      await client.query(
        `INSERT INTO studio.model_versions (name, version, kind, base_model, file_path, active, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [name, version, kind, base, filePath, active, notes],
      );
    }
  }
}

async function seedShowcase(client) {
  const existing = await client.query('SELECT count(*)::int AS count FROM studio.showcase_items');
  if (existing.rows[0].count > 0) return;
  const items = [
    ['Slime', 'Monster', 'characters', '/assets/showcase/slime.png', 1],
    ['Skeleton', 'Warrior', 'characters', '/assets/showcase/skeleton.png', 2],
    ['Ranger', 'Elf', 'characters', '/assets/showcase/ranger.png', 3],
    ['Dragon', 'Hatchling', 'characters', '/assets/showcase/dragon.png', 4],
    ['Cat mage', 'Caster', 'characters', '/assets/showcase/cat-mage.png', 5],
    ['Blacksmith', 'Dwarf', 'characters', '/assets/showcase/blacksmith.png', 6],
    ['Fire wizard', 'Mage', 'characters', '/assets/showcase/wizard.png', 7],
    ['Knight', 'Warrior', 'characters', '/assets/showcase/knight.png', 8],
    ['Forest path', 'Background', 'worlds', '/assets/showcase/forest.png', 9],
    ['Crystal cave', 'Background', 'worlds', '/assets/showcase/crystal-cave.png', 10],
    ['Mountain valley', 'Background', 'worlds', '/assets/showcase/valley.png', 11],
    ['Desert oasis', 'Background', 'worlds', '/assets/showcase/oasis.png', 12],
    ['Snow village', 'Background', 'worlds', '/assets/showcase/snow-village.png', 13],
    ['Tavern', 'Background', 'worlds', '/assets/showcase/tavern.png', 14],
    ['Treasure chest', 'Item', 'items', '/assets/showcase/chest.png', 15],
    ['Healing potion', 'Item', 'items', '/assets/showcase/potion.png', 16],
    ['Ruby ring', 'Item', 'items', '/assets/showcase/ring.png', 17],
    ['Magic scroll', 'Item', 'items', '/assets/showcase/scroll.png', 18],
    ['Enchanted sword', 'Weapon', 'items', '/assets/showcase/sword.png', 19],
    ['Kite shield', 'Armor', 'items', '/assets/showcase/shield.png', 20],
    ['Fireball', 'Effect', 'items', '/assets/showcase/fireball.png', 21],
    ['Mana crystal', 'Item', 'items', '/assets/showcase/crystal.png', 22],
  ];
  for (const [title, subtitle, category, imageUrl, sortOrder] of items) {
    await client.query(
      `INSERT INTO studio.showcase_items (title, subtitle, category, image_url, sort_order, featured, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [title, subtitle, category, imageUrl, sortOrder, sortOrder <= 8],
    );
  }
}

async function seedDemoActivity(client, demoUserId, adminUserId) {
  const existing = await client.query('SELECT count(*)::int AS count FROM studio.generations');
  if (existing.rows[0].count > 0) return;
  const samples = [
    [demoUserId, 'character', 'PixelForge Engine', 'a fire wizard in a red robe holding a burning staff', 256, 256, 'completed', 18400],
    [demoUserId, 'character', 'PixelForge Engine', 'a skeleton knight with a blue cape and golden sword', 256, 256, 'completed', 19100],
    [demoUserId, 'background', 'PixelForge Engine', 'a crystal cave with glowing turquoise pools', 256, 144, 'completed', 9800],
    [demoUserId, 'item', 'PixelForge Engine', 'a golden treasure chest with a glowing blue gem', 96, 96, 'completed', 7100],
    [adminUserId, 'background', 'PixelForge Engine', 'epic castle on a cliff beside a glowing lake at sunset', 512, 288, 'completed', 12200],
  ];
  let index = 0;
  for (const [userId, kind, provider, prompt, width, height, status, duration] of samples) {
    index += 1;
    await client.query(
      `INSERT INTO studio.generations (id, user_id, kind, provider, model, prompt, width, height, steps, guidance, style_scale, status, duration_ms, created_at, completed_at)
       VALUES ($1, $2, $3, $4, 'lora_real_v5', $5, $6, $7, 20, 6.5, 1.0, $8, $9, now() - ($10 || ' hours')::interval, now() - ($10 || ' hours')::interval)`,
      [`seed-${index}-${Date.now()}`, userId, kind, provider, prompt, width, height, status, duration, index * 6],
    );
  }
  const project = await client.query(
    `INSERT INTO studio.projects (user_id, name, slug, description, cover_url, is_public)
     VALUES ($1, 'First PixelForge Project', 'first-project', 'Sample project created with the demo account.', '/assets/showcase/forest.png', true) RETURNING id`,
    [demoUserId],
  );
  await client.query(
    `INSERT INTO studio.assets (user_id, project_id, name, kind, file_url, width, height, prompt, model, provider, is_public)
     VALUES ($1, $2, 'Fire wizard', 'character', '/assets/showcase/wizard.png', 256, 256, 'a fire wizard in a red robe', 'lora_real_v5', 'PixelForge Engine', true)`,
    [demoUserId, project.rows[0].id],
  );
  await client.query('UPDATE billing.credit_balances SET balance = 46, lifetime_spent = 4 WHERE user_id = $1', [demoUserId]);
  await client.query(
    `INSERT INTO billing.credit_transactions (user_id, amount, kind, reason) VALUES ($1, -4, 'generation', '4 demo generations')`,
    [demoUserId],
  );
  await client.query(
    `INSERT INTO identity.notifications (user_id, type, title, body, link)
     VALUES ($1, 'welcome', 'Welcome to PixelForge', 'Your account is ready. Start creating in the studio or open the desktop client.', 'account.html')`,
    [demoUserId],
  );
}

export async function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      assertSeedCredentials();
      const client = await createClientWithFallback();
      try {
        const created = await applySchema(client);
        if (created) log.info(`Database schema applied (${client.kind})`);
      } catch (error) {
        log.error(`Schema setup failed: ${error.message}`);
        throw error;
      }
      const adminId = await ensureSeedUser(client, DEFAULT_ADMIN, 9999);
      const demoId = await ensureSeedUser(client, DEFAULT_DEMO, 50);
      await seedModels(client);
      await seedShowcase(client);
      await seedDemoActivity(client, demoId, adminId);
      return client;
    })();
  }
  return dbPromise;
}

export async function query(text, params = []) {
  const client = await getDb();
  return client.query(text, params);
}

export async function dbInfo() {
  const client = await getDb();
  const tables = await client.query(
    `SELECT table_schema AS schema, count(*)::int AS tables
     FROM information_schema.tables
     WHERE table_schema IN ('identity','billing','studio','training','ai','community','support','analytics')
     GROUP BY table_schema ORDER BY table_schema`,
  );
  const total = tables.rows.reduce((sum, row) => sum + Number(row.tables), 0);
  const foreignKeys = await client.query(
    `SELECT count(*)::int AS count
     FROM pg_constraint con
     JOIN pg_namespace n ON n.oid = con.connamespace
     WHERE con.contype = 'f' AND n.nspname = ANY($1::text[])`,
    [DB_SCHEMAS],
  );
  return {
    engine: dbKind,
    totalTables: total,
    foreignKeys: Number(foreignKeys.rows[0]?.count || 0),
    schemas: tables.rows.map((r) => ({ schema: r.schema, tables: Number(r.tables) })),
  };
}

export async function closeDb() {
  if (!dbPromise) return;
  const client = await dbPromise;
  dbPromise = null;
  try {
    await client.close();
  } catch {
    // ignore close errors during shutdown
  }
}
