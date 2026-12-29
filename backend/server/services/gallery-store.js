import fs from 'node:fs/promises';
import { config, GALLERY_FILE } from '../config.js';

let items = [];
let writeChain = Promise.resolve();

export async function initGallery() {
  try {
    const raw = await fs.readFile(GALLERY_FILE, 'utf8');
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
      const tmp = `${GALLERY_FILE}.tmp`;
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, GALLERY_FILE);
    });
  return writeChain;
}

export function listGallery() {
  return items;
}

export async function addGalleryItem(item) {
  items.unshift(item);
  if (items.length > config.limits.maxGalleryItems) items = items.slice(0, config.limits.maxGalleryItems);
  await persist();
  return item;
}

export async function removeGalleryItem(id) {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return null;
  const [removed] = items.splice(index, 1);
  await persist();
  return removed;
}
