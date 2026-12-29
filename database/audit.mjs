import 'dotenv/config';
import {
  SCHEMAS,
  getForeignKeyDetails,
  getForeignKeys,
  hasPostgresUrl,
  loadExpected,
  openTarget,
} from './sync-constraints.mjs';

const ALLOWED_UNLINKED_COLUMNS = new Set([
  'billing.credit_transactions.reference_id',
  'billing.usage_events.reference_id',
  'identity.audit_logs.entity_id',
  'identity.oauth_accounts.provider_account_id',
  'billing.payments.provider_payment_id',
]);

const REFERENCE_MINIMUMS = {
  'identity.roles': 4,
  'billing.plans': 3,
  'studio.palettes': 4,
  'studio.style_presets': 5,
  'ai.providers': 5,
  'support.feature_flags': 4,
  'support.settings': 5,
  'support.faq_entries': 3,
  'community.badges': 3,
};

const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
const failures = [];
const warnings = [];

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

if (!hasPostgresUrl()) {
  warn('DATABASE_URL is not set; auditing the embedded PGlite database instead of PostgreSQL.');
}

const target = await openTarget();
try {
  const expected = await loadExpected();
  const schemaList = SCHEMAS.map((name) => `'${name}'`).join(',');

  const tableRows = (await target.query(
    `SELECT table_schema, table_name
     FROM information_schema.tables
     WHERE table_schema IN (${schemaList}) AND table_type = 'BASE TABLE'
     ORDER BY table_schema, table_name`,
  )).rows;
  const existingTables = new Set(tableRows.map((row) => `${row.table_schema}.${row.table_name}`));
  const expectedTables = new Set(expected.tables.map((row) => `${row.table_schema}.${row.table_name}`));
  for (const table of expectedTables) {
    if (!existingTables.has(table)) fail(`missing table ${table}`);
  }

  const actualFks = await getForeignKeys(target);
  const actualByKey = new Map(actualFks.map((fk) => [`${fk.table_name}.${fk.name}`, fk]));
  const missingFks = [];
  const mismatchedFks = [];
  for (const fk of expected.fks) {
    const key = `${fk.table_name}.${fk.name}`;
    const found = actualByKey.get(key);
    if (!found) missingFks.push(key);
    else if (found.definition !== fk.definition) mismatchedFks.push(`${key}: expected "${fk.definition}", found "${found.definition}"`);
  }
  if (missingFks.length) fail(`missing foreign keys (${missingFks.length}): ${missingFks.join(', ')}`);
  if (mismatchedFks.length) fail(`foreign key definitions differ (${mismatchedFks.length}): ${mismatchedFks.join('; ')}`);

  const expectedColumnKeys = new Set(expected.columns.map((col) => `${col.table_schema}.${col.table_name}.${col.column_name}`));
  const actualColumns = (await target.query(
    `SELECT table_schema, table_name, column_name, data_type, is_nullable
     FROM information_schema.columns
     WHERE table_schema IN (${schemaList})`,
  )).rows;
  const actualColumnKeys = new Set(actualColumns.map((col) => `${col.table_schema}.${col.table_name}.${col.column_name}`));
  const missingColumns = expected.columns.filter((col) => !actualColumnKeys.has(`${col.table_schema}.${col.table_name}.${col.column_name}`));
  if (missingColumns.length) fail(`missing columns (${missingColumns.length}): ${missingColumns.map((col) => `${col.table_schema}.${col.table_name}.${col.column_name}`).join(', ')}`);
  const extraColumns = actualColumns.filter((col) => !expectedColumnKeys.has(`${col.table_schema}.${col.table_name}.${col.column_name}`));
  if (extraColumns.length) warn(`extra columns not in schema.sql: ${extraColumns.map((col) => `${col.table_schema}.${col.table_name}.${col.column_name}`).join(', ')}`);

  const fkDetails = await getForeignKeyDetails(target);
  const linkedColumns = new Set();
  for (const fk of fkDetails) {
    if ((fk.child_columns || []).length === 1) linkedColumns.add(`${fk.child_schema}.${fk.child_table}.${fk.child_columns[0]}`);
  }
  const idColumns = actualColumns.filter((col) => col.column_name.endsWith('_id') && col.column_name !== 'id' && ['bigint', 'integer', 'smallint', 'uuid'].includes(col.data_type));
  const allowedUnlinked = [];
  const missingLinks = [];
  for (const col of idColumns) {
    const key = `${col.table_schema}.${col.table_name}.${col.column_name}`;
    if (linkedColumns.has(key)) continue;
    if (ALLOWED_UNLINKED_COLUMNS.has(key)) {
      allowedUnlinked.push(key);
      continue;
    }
    missingLinks.push(key);
  }
  if (missingLinks.length) fail(`id columns without a foreign key (${missingLinks.length}): ${missingLinks.join(', ')}`);

  let orphanChecks = 0;
  const orphanRows = [];
  for (const fk of fkDetails) {
    const childCols = fk.child_columns || [];
    const parentCols = fk.parent_columns || [];
    if (!childCols.length || childCols.length !== parentCols.length) continue;
    orphanChecks += 1;
    const notNull = childCols.map((col) => `c.${quote(col)} IS NOT NULL`).join(' AND ');
    const join = parentCols.map((col, index) => `p.${quote(col)} = c.${quote(childCols[index])}`).join(' AND ');
    const sql = `SELECT count(*)::int AS n FROM ${quote(fk.child_schema)}.${quote(fk.child_table)} c
      WHERE ${notNull} AND NOT EXISTS (
        SELECT 1 FROM ${quote(fk.parent_schema)}.${quote(fk.parent_table)} p WHERE ${join}
      )`;
    const result = await target.query(sql);
    const count = Number(result.rows[0]?.n || 0);
    if (count > 0) orphanRows.push(`${fk.child_schema}.${fk.child_table}.${fk.name}: ${count}`);
  }
  if (orphanRows.length) fail(`orphan rows found: ${orphanRows.join('; ')}`);

  const referenceCounts = {};
  for (const [table, minimum] of Object.entries(REFERENCE_MINIMUMS)) {
    const [schema, name] = table.split('.');
    const result = await target.query(`SELECT count(*)::int AS n FROM ${quote(schema)}.${quote(name)}`);
    const count = Number(result.rows[0]?.n || 0);
    referenceCounts[table] = count;
    if (count < minimum) fail(`reference table ${table} has ${count} rows, expected at least ${minimum}`);
  }

  const counts = {};
  for (const table of ['identity.users', 'studio.showcase_items', 'studio.generations', 'billing.credit_balances']) {
    const [schema, name] = table.split('.');
    const result = await target.query(`SELECT count(*)::int AS n FROM ${quote(schema)}.${quote(name)}`);
    counts[table] = Number(result.rows[0]?.n || 0);
  }

  console.log('PixelForge database audit');
  console.log(`  target: ${target.kind}${hasPostgresUrl() ? ' (DATABASE_URL)' : ' (embedded)'}`);
  console.log(`  tables: ${existingTables.size} across ${SCHEMAS.length} schemas (expected ${expectedTables.size})`);
  console.log(`  foreign keys: ${actualFks.length} (expected ${expected.fks.length}, missing ${missingFks.length}, mismatched ${mismatchedFks.length})`);
  console.log(`  orphan scan: ${orphanChecks} constraints checked, ${orphanRows.length} with orphans`);
  console.log(`  id columns linked: ${idColumns.length - allowedUnlinked.length - missingLinks.length}/${idColumns.length} (${allowedUnlinked.length} polymorphic/external allowed, ${missingLinks.length} missing)`);
  console.log(`  columns: ${actualColumns.length} (missing ${missingColumns.length}, extra ${extraColumns.length})`);
  console.log('  reference data: ' + Object.entries(referenceCounts).map(([table, count]) => `${table.split('.')[1]}=${count}`).join(', '));
  console.log('  live data: ' + Object.entries(counts).map(([table, count]) => `${table.split('.')[1]}=${count}`).join(', '));
  if (warnings.length) console.log('  warnings:\n    ' + warnings.join('\n    '));
  if (failures.length) {
    console.log('  failures:\n    ' + failures.join('\n    '));
    console.log('RESULT: FAIL');
    process.exitCode = 1;
  } else {
    console.log('RESULT: PASS');
  }
} finally {
  await target.close();
}
