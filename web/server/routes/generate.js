import { Router } from 'express';
import { validateGeneration, validateConversion } from '../utils/validate.js';
import { startGeneration } from '../services/generation-service.js';
import { convertImage } from '../services/conversion-service.js';

export const generateRouter = Router();

generateRouter.post('/generate', async (req, res, next) => {
  try {
    const request = {
      ...validateGeneration(req.body || {}),
      userId: req.user?.id || null,
      user: req.user || null,
    };
    const job = await startGeneration(request);
    res.status(202).json({ jobId: job.id, status: job.status, credits: job.creditBalance });
  } catch (error) {
    next(error);
  }
});

generateRouter.post('/convert', async (req, res, next) => {
  try {
    const result = await convertImage(validateConversion(req.body || {}));
    res.json(result);
  } catch (error) {
    next(error);
  }
});
