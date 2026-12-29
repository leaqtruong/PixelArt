import { AppError } from '../../utils/errors.js';

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

export function decodeDataUrl(dataUrl) {
  const match = DATA_URL_RE.exec(String(dataUrl || ''));
  if (!match) throw new AppError(400, 'Expected a base64 PNG, JPEG or WebP data URL.', 'invalid_image');
  return { mime: match[1].toLowerCase().replace('jpg', 'jpeg'), buffer: Buffer.from(match[2], 'base64') };
}

export function decodeBase64(value) {
  const raw = String(value || '').replace(/^data:[^;]+;base64,/, '');
  if (!raw) throw new AppError(502, 'Provider returned an empty image.', 'empty_image');
  return Buffer.from(raw, 'base64');
}

export function toDataUrl(buffer, mime = 'image/png') {
  return `data:${mime};base64,${Buffer.from(buffer).toString('base64')}`;
}
