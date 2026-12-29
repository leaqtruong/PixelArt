import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { CIVITAI_REGISTRY_FILE, MODELS_DIR } from '../../config.js';

let items = [];
let writeChain = Promise.resolve();

export async function initCivitaiRegistry() {
  await fs.mkdir(MODELS_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(CIVITAI_REGISTRY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    items = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : [];
  } catch {
    items = [];
  }
  return items;
}

function persist() {
  const snapshot = JSON.stringify({ items }, null, 2);
  writeChain = writeChain
    .catch(() => undefined)
    .then(async () => {
      await fs.mkdir(MODELS_DIR, { recursive: true });
      const tmp = `${CIVITAI_REGISTRY_FILE}.tmp`;
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, CIVITAI_REGISTRY_FILE);
    });
  return writeChain;
}

export function listInstalledModels() {
  return items;
}

export function getInstalledModel(id) {
  if (!id) return null;
  return items.find((item) => item.id === id || String(item.versionId) === String(id)) || null;
}

export function findInstalledByVersion(versionId) {
  return items.find((item) => String(item.versionId) === String(versionId)) || null;
}

export function publicInstalledModel(item) {
  if (!item) return null;
  return { ...item };
}

export function resolveModelPath(relativePath) {
  const root = path.resolve(MODELS_DIR);
  const absolute = path.resolve(root, relativePath);
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    throw new Error('Refusing to access a model outside the models folder.');
  }
  return absolute;
}

export async function addInstalledModel(entry) {
  const item = {
    id: randomUUID(),
    installedAt: new Date().toISOString(),
    ...entry,
  };
  items.unshift(item);
  await persist();
  return item;
}

export async function removeInstalledModel(id) {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return null;
  const [removed] = items.splice(index, 1);
  await persist();

  if (removed.relativePath) {
    try {
      const absolute = resolveModelPath(removed.relativePath);
      await fs.rm(absolute, { force: true });
      await fs.rm(`${absolute}.part`, { force: true });
    } catch {
      // Missing file is fine.
    }
  }
  return removed;
}
