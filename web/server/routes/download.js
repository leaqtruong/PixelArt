import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { resolveSafe } from '../services/output-store.js';
import { AppError } from '../utils/errors.js';

export const downloadRouter = Router();

downloadRouter.get('/download', async (req, res, next) => {
  try {
    const file = String(req.query.file || '');
    if (!file) throw new AppError(400, 'Missing file parameter.', 'file_required');

    let source;
    try {
      source = await fs.readFile(resolveSafe(file));
    } catch {
      throw new AppError(404, 'That image is no longer on disk.', 'file_not_found');
    }

    const format = req.query.format === 'jpg' || req.query.format === 'jpeg' ? 'jpg' : 'png';
    const base = path.basename(file, path.extname(file));
    const name = String(req.query.name || `pixel-${base}`).replace(/[^a-zA-Z0-9._-]+/g, '-');

    if (format === 'jpg') {
      const jpeg = await sharp(source)
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
        .toBuffer();
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.jpg"`);
      res.send(jpeg);
      return;
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.png"`);
    res.send(source);
  } catch (error) {
    next(error);
  }
});
