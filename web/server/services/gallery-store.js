import fs from 'node:fs/promises';
import { GALLERY_FILE } from '../config.js';
import { getDb } from '../db/index.js';

const KNOWN_KEYS = new Set([
  'id', 'jobId', 'userId', 'file', 'url', 'mode', 'kind', 'prompt', 'provider', 'model',
  'width', 'height', 'size', 'palette', 'seed', 'frames', 'tool', 'createdAt',
]);

function toItem(row) {
  const extra = row.meta && typeof row.meta === 'object' ? row.meta : {};
  const item = {
    ...extra,
    id: row.id,
    jobId: row.job_id,
    file: row.file,
    url: row.url,
    mode: row.mode,
    kind: row.kind,
    prompt: row.prompt,
    provider: row.provider,
    model: row.model,
    width: row.width,
    height: row.height,
    size: row.size,
    palette: row.palette,
    seed: row.seed,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
  if (row.frames !== null && row.frames !== undefined) item.frames = row.frames;
  if (row.tool) item.tool = row.tool;
  return item;
}

function extraMeta(item) {
  const extra = {};
  for (const [key, value] of Object.entries(item)) {
    if (!KNOWN_KEYS.has(key)) extra[key] = value;
  }
  return extra;
}

async function insertItem(db, item) {
  await db.query(
    `INSERT INTO studio.gallery_items
      (id, job_id, user_id, file, url, mode, kind, prompt, provider, model, width, height, size, palette, seed, frames, tool, meta, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16::jsonb,$17,$18::jsonb,COALESCE($19::timestamptz, now()))
     ON CONFLICT (id) DO NOTHING`,
    [
      String(item.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`),
      item.jobId || null,
      item.userId || null,
      item.file || null,
      item.url || '',
      item.mode || null,
      item.kind || item.mode || null,
      item.prompt || null,
      item.provider || null,
      item.model || null,
      Number.isFinite(Number(item.width)) ? Number(item.width) : null,
      Number.isFinite(Number(item.height)) ? Number(item.height) : null,
      JSON.stringify(item.size ?? null),
      item.palette || null,
      item.seed === undefined || item.seed === null || item.seed === '' ? null : Number(item.seed),
      item.frames === undefined || item.frames === null ? null : JSON.stringify(item.frames),
      item.tool || null,
      JSON.stringify(extraMeta(item)),
      item.createdAt || null,
    ],
  );
}

export async function initGallery() {
  const db = await getDb();
  const count = await db.query('SELECT count(*)::int AS n FROM studio.gallery_items');
  if (count.rows[0]?.n > 0) return listGallery();
  try {
    const raw = await fs.readFile(GALLERY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const legacy = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : [];
    for (const item of legacy) await insertItem(db, item);
  } catch {
    // No legacy gallery file to import.
  }
  return listGallery();
}

export async function listGallery() {
  const db = await getDb();
  const result = await db.query('SELECT * FROM studio.gallery_items ORDER BY created_at DESC, id DESC');
  return result.rows.map(toItem);
}

export async function addGalleryItem(item) {
  const db = await getDb();
  await insertItem(db, item);
  await db.query(
    `DELETE FROM studio.gallery_items WHERE id IN (
       SELECT id FROM studio.gallery_items ORDER BY created_at DESC, id DESC OFFSET 300
     )`,
  );
  return item;
}

export async function removeGalleryItem(id) {
  const db = await getDb();
  const result = await db.query('DELETE FROM studio.gallery_items WHERE id = $1 RETURNING *', [String(id)]);
  return result.rows.length ? toItem(result.rows[0]) : null;
}
