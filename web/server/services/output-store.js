import fs from 'node:fs/promises';
import path from 'node:path';
import { OUTPUTS_DIR } from '../config.js';

const ROOT = path.resolve(OUTPUTS_DIR);

export async function ensureOutputsDir() {
  await fs.mkdir(ROOT, { recursive: true });
}

export function resolveSafe(relativePath) {
  const absolute = path.resolve(ROOT, relativePath);
  if (absolute !== ROOT && !absolute.startsWith(ROOT + path.sep)) {
    throw new Error(`Refusing to access path outside outputs: ${relativePath}`);
  }
  return absolute;
}

export async function writeOutput(relativePath, buffer) {
  const absolute = resolveSafe(relativePath);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, buffer);
  return absolute;
}

export async function deleteOutput(relativePath) {
  if (!relativePath) return;
  try {
    await fs.rm(resolveSafe(relativePath), { force: true });
  } catch {
    // Missing files are fine.
  }
}
