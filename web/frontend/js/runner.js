import { api } from './api.js';
import { state, selectImage } from './state.js';
import { refreshGallery } from './gallery.js';
import { toast } from './toast.js';
import { hideStatus, setBusy, showStatus } from './ui.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runTool(tool, values, button) {
  if (state.busy) return;
  setBusy(true, button);
  showStatus('Queued…');

  try {
    const response = await tool.run(values);

    if (response?.jobId) {
      const job = await pollJob(response.jobId);
      if (job.status !== 'completed') {
        throw new Error(job.error?.message || 'Generation failed.');
      }
      const items = await refreshGallery();
      const fresh = items.find((item) => item.jobId === response.jobId);
      if (fresh) selectImage(fresh);
      toast(tool.successMessage || 'Asset generated.', 'success');
      return;
    }

    if (response?.image) {
      const items = await refreshGallery();
      const fresh = items.find((item) => item.url === response.image.url);
      if (fresh) selectImage(fresh);
      toast(tool.successMessage || 'Done.', 'success');
      return;
    }

    throw new Error('The server returned an unexpected response.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    setBusy(false, button);
    hideStatus();
  }
}

async function pollJob(jobId) {
  const startedAt = Date.now();
  while (true) {
    await sleep(800);
    const job = await api.getJob(jobId);
    const latest = job.progress?.[job.progress.length - 1]?.message;
    showStatus(latest || `Status: ${job.status}`);
    if (job.status === 'completed' || job.status === 'failed') return job;
    if (Date.now() - startedAt > 25 * 60 * 1000) {
      throw new Error('Timed out waiting for the job.');
    }
  }
}
