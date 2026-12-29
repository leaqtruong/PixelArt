import { Router } from 'express';
import { listGallery, removeGalleryItem } from '../services/gallery-store.js';
import { deleteOutput } from '../services/output-store.js';
import { AppError } from '../utils/errors.js';

export const galleryRouter = Router();

galleryRouter.get('/gallery', async (_req, res, next) => {
  try {
    res.json({ items: await listGallery() });
  } catch (error) {
    next(error);
  }
});

galleryRouter.delete('/gallery/:id', async (req, res) => {
  const removed = await removeGalleryItem(req.params.id);
  if (!removed) throw new AppError(404, 'Gallery item not found.', 'gallery_not_found');
  await deleteOutput(removed.file);
  res.json({ ok: true, id: removed.id });
});
