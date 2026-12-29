import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR } from '../config.js';

const SECRET_FILE = path.join(DATA_DIR, '.app-secret');
let cachedKey = null;

function getKey() {
  if (cachedKey) return cachedKey;
  let secret = String(process.env.APP_SECRET || '').trim();
  if (!secret) {
    try {
      if (fs.existsSync(SECRET_FILE)) {
        secret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      } else {
        secret = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(SECRET_FILE, secret, { encoding: 'utf8', mode: 0o600 });
      }
    } catch {
      secret = 'pixelforge-local-development-secret';
    }
  }
  cachedKey = crypto.scryptSync(secret, 'pixelforge-credential-box', 32);
  return cachedKey;
}

export function encryptSecret(plainText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload) {
  try {
    const [version, ivB64, tagB64, dataB64] = String(payload || '').split(':');
    if (version !== 'v1') return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
