import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, '..');
const SCHEMA_FILE = path.join(here, 'schema.sql');
export const SCHEMAS = ['identity', 'billing', 'studio', 'training', 'ai', 'community', 'support', 'analytics'];

function schemaList() {
  return SCHEMAS.map((name) => `'${name}'`).join(',');
}

function quoteIdent(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function quoteQualified(name) {
  return String(name).split('.').map(quoteIdent).join('.');
}

export function hasPostgresUrl() {
  const url = String(process.env.DATABASE_URL || '').trim();
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

export async function openTarget({ pgliteDir } = {}) {
  if (hasPostgresUrl()) {
    const url = String(process.env.DATABASE_URL).trim();
    const ssl = /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false };
    const pool = new pg.Pool({ connectionString: url, ssl, max: 4 });
    await pool.query('SELECT 1');
    return {
      kind: 'postgres',
      query: (text, params = []) => pool.query(text, params),
      exec: (text) => pool.query(text),
      close: () => pool.end(),
    };
  }
  const dir = pgliteDir || path.join(ROOT_DIR, 'data', 'pixelforge-db');
  fs.mkdirSync(dir, { recursive: true });
  const pglite = new PGlite(dir);
  await pglite.query('SELECT 1');
  return {
    kind: 'pglite',
    query: (text, params = []) => pglite.query(text, params),
    exec: (text) => pglite.exec(text),
    close: () => pglite.close(),
  };
}

export async function loadExpected() {
  const memory = new PGlite('memory://');
  try {
    await memory.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'));
    const fks = await getForeignKeys(memory);
    const columns = await memory.query(
      `SELECT table_schema, table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema IN (${schemaList()})
       ORDER BY table_schema, table_name, ordinal_position`,
    );
    const tables = await memory.query(
      `SELECT table_schema, table_name
       FROM information_schema.tables
       WHERE table_schema IN (${schemaList()}) AND table_type = 'BASE TABLE'
       ORDER BY table_schema, table_name`,
    );
    return { fks, columns: columns.rows, tables: tables.rows };
  } finally {
    await memory.close();
  }
}

export async function getForeignKeys(client) {
  const result = await client.query(
    `SELECT n.nspname || '.' || cl.relname AS table_name,
            con.conname AS name,
            pg_get_constraintdef(con.oid) AS definition
     FROM pg_constraint con
     JOIN pg_class cl ON cl.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = cl.relnamespace
     WHERE con.contype = 'f' AND n.nspname IN (${schemaList()})
     ORDER BY 1, 2`,
  );
  return result.rows.map((row) => ({ table_name: row.table_name, name: row.name, definition: row.definition }));
}

export async function getForeignKeyDetails(client) {
  const result = await client.query(
    `SELECT n.nspname AS child_schema,
            cl.relname AS child_table,
            con.conname AS name,
            fn.nspname AS parent_schema,
            fcl.relname AS parent_table,
            ARRAY(
              SELECT a.attname::text
              FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
              ORDER BY k.ord
            )::text[] AS child_columns,
            ARRAY(
              SELECT a.attname::text
              FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum
              ORDER BY k.ord
            )::text[] AS parent_columns
     FROM pg_constraint con
     JOIN pg_class cl ON cl.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = cl.relnamespace
     JOIN pg_class fcl ON fcl.oid = con.confrelid
     JOIN pg_namespace fn ON fn.oid = fcl.relnamespace
     WHERE con.contype = 'f' AND n.nspname IN (${schemaList()})
     ORDER BY 1, 2, 3`,
  );
  return result.rows;
}

export async function syncConstraints(client, expected, { log = () => {} } = {}) {
  const existing = await getForeignKeys(client);
  const existingByKey = new Map(existing.map((fk) => [`${fk.table_name}.${fk.name}`, fk]));
  const added = [];
  const mismatched = [];
  const failed = [];

  for (const fk of expected.fks) {
    const key = `${fk.table_name}.${fk.name}`;
    const current = existingByKey.get(key);
    if (current) {
      if (current.definition !== fk.definition) {
        mismatched.push(`${key}: expected "${fk.definition}", found "${current.definition}"`);
        log(`! definition differs: ${key}`);
      }
      continue;
    }
    try {
      await client.query(`ALTER TABLE ${quoteQualified(fk.table_name)} ADD CONSTRAINT ${quoteIdent(fk.name)} ${fk.definition}`);
      added.push(key);
      log(`+ added foreign key ${key}`);
    } catch (error) {
      failed.push(`${key}: ${error.message}`);
      log(`! could not add ${key}: ${error.message}`);
    }
  }

  const expectedKeys = new Set(expected.fks.map((fk) => `${fk.table_name}.${fk.name}`));
  const extra = existing.filter((fk) => !expectedKeys.has(`${fk.table_name}.${fk.name}`)).map((fk) => `${fk.table_name}.${fk.name}`);

  return { added, mismatched, failed, extra, expected: expected.fks.length, before: existing.length, after: existing.length + added.length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  if (!hasPostgresUrl()) {
    console.log('DATABASE_URL is not set; embedded PGlite databases receive constraints directly from schema.sql.');
    process.exit(0);
  }
  const target = await openTarget();
  try {
    const expected = await loadExpected();
    const result = await syncConstraints(target, expected, { log: console.log });
    console.log(`Foreign keys: ${result.before} before, ${result.added.length} added, ${result.after} of ${result.expected} expected.`);
    if (result.failed.length) {
      console.error('Failed constraints:\n  ' + result.failed.join('\n  '));
      process.exitCode = 1;
    }
  } finally {
    await target.close();
  }
}
