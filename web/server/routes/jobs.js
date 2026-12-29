import { Router } from 'express';
import { getJob, publicJob } from '../services/job-store.js';
import { AppError } from '../utils/errors.js';

export const jobsRouter = Router();

jobsRouter.get('/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw new AppError(404, 'Job not found or expired.', 'job_not_found');
  res.json(publicJob(job));
});
