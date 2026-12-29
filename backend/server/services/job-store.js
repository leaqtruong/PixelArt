import { randomUUID } from 'node:crypto';

const jobs = new Map();
const TTL_MS = 60 * 60 * 1000;
const MAX_PROGRESS = 60;

export function createJob(initial = {}) {
  const job = {
    id: randomUUID(),
    status: 'queued',
    progress: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...initial,
  };
  jobs.set(job.id, job);
  const timer = setTimeout(() => jobs.delete(job.id), TTL_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return job;
}

export function getJob(id) {
  return jobs.get(id) || null;
}

export function updateJob(id, patch) {
  const job = jobs.get(id);
  if (!job) return null;
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  return job;
}

export function addProgress(id, message) {
  const job = jobs.get(id);
  if (!job) return;
  job.progress.push({ at: Date.now(), message });
  if (job.progress.length > MAX_PROGRESS) job.progress.splice(0, job.progress.length - MAX_PROGRESS);
  job.updatedAt = new Date().toISOString();
}

export function publicJob(job) {
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    mode: job.mode,
    provider: job.provider,
    prompt: job.prompt,
    width: job.width,
    height: job.height,
    images: job.images || [],
    meta: job.meta || null,
    error: job.error || null,
    progress: job.progress,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}
