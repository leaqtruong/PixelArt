import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { loadExpected, syncConstraints } from './sync-constraints.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, 'schema.sql');
const sql = fs.readFileSync(schemaPath, 'utf8');
const url = String(process.env.DATABASE_URL || '').trim();

const SCHEMAS = ['identity', 'billing', 'studio', 'training', 'ai', 'community', 'support', 'analytics'];

let client;
let label;
let close;
if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
  const ssl = /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false };
  const pool = new pg.Pool({ connectionString: url, ssl, max: 2 });
  client = {
    exec: (text) => pool.query(text),
    query: (text, params = []) => pool.query(text, params),
  };
  close = () => pool.end();
  label = 'PostgreSQL (DATABASE_URL)';
} else {
  const memory = new PGlite('memory://');
  client = {
    exec: (text) => memory.exec(text),
    query: (text, params = []) => memory.query(text, params),
  };
  close = () => memory.close();
  label = 'PGlite validation run (set DATABASE_URL to apply to production Postgres)';
}

try {
  await client.exec(sql);
  const expected = await loadExpected();
  const synced = await syncConstraints(client, expected, { log: (line) => console.log('  ' + line) });
  if (synced.added.length) console.log(`Synced ${synced.added.length} missing foreign key(s) onto existing tables.`);
  if (synced.failed.length) {
    console.error('Failed to add foreign keys:\n  ' + synced.failed.join('\n  '));
    process.exitCode = 1;
  }
  const result = await client.query(
    `SELECT table_schema AS schema, count(*)::int AS tables
     FROM information_schema.tables
     WHERE table_schema = ANY($1::text[])
     GROUP BY table_schema ORDER BY table_schema`,
    [SCHEMAS],
  );
  const total = result.rows.reduce((sum, row) => sum + Number(row.tables), 0);
  console.log(`Applied database/schema.sql against ${label}`);
  for (const row of result.rows) console.log(`  ${row.schema.padEnd(10)} ${String(row.tables).padStart(3)} tables`);
  console.log(`Total: ${total} tables across ${result.rows.length} schemas`);
  if (total < 50) {
    console.error('Expected at least 50 tables.');
    process.exitCode = 1;
  }
} finally {
  await close();
}
