import { randomUUID } from 'node:crypto';
import { writeOutput } from './output-store.js';
import { addGalleryItem } from './gallery-store.js';
import { imageInfo } from './imaging/pixelate.js';

function folderFor(jobId, tool) {
  return jobId || `${tool}/${randomUUID()}`;
}

export async function saveSingleImage({ buffer, jobId, tool, prompt, meta = {}, palette = 'none', seed = null }) {
  const folder = folderFor(jobId, tool);
  const relativePath = `${folder}/image.png`;
  await writeOutput(relativePath, buffer);
  const info = await imageInfo(buffer);
  const url = `/outputs/${relativePath}`;

  await addGalleryItem({
    id: randomUUID(),
    jobId: folder,
    file: relativePath,
    url,
    frames: null,
    frameLabels: null,
    mode: tool,
    tool,
    prompt,
    provider: meta.provider || 'pixellab',
    model: meta.model || tool,
    width: info.width,
    height: info.height,
    size: Math.max(info.width, info.height),
    palette,
    seed,
    createdAt: new Date().toISOString(),
  });

  return { image: { url, width: info.width, height: info.height }, images: [{ url, width: info.width, height: info.height }] };
}

export async function saveFrameSet({ buffers, labels = [], jobId, tool, prompt, meta = {}, palette = 'none', seed = null }) {
  if (!buffers.length) throw new Error('No frames to save.');
  const folder = folderFor(jobId, tool);
  const urls = [];

  for (let index = 0; index < buffers.length; index += 1) {
    const relativePath = `${folder}/${String(index).padStart(2, '0')}.png`;
    await writeOutput(relativePath, buffers[index]);
    urls.push(`/outputs/${relativePath}`);
  }

  const info = await imageInfo(buffers[0]);
  const frames = urls.map((url, index) => ({
    url,
    label: labels[index] || `frame ${index + 1}`,
  }));

  await addGalleryItem({
    id: randomUUID(),
    jobId: folder,
    file: `${folder}/00.png`,
    url: urls[0],
    frames: urls,
    frameLabels: frames.map((frame) => frame.label),
    mode: tool,
    tool,
    prompt,
    provider: meta.provider || 'pixellab',
    model: meta.model || tool,
    width: info.width,
    height: info.height,
    size: Math.max(info.width, info.height),
    palette,
    seed,
    createdAt: new Date().toISOString(),
  });

  return {
    image: { url: urls[0], width: info.width, height: info.height },
    images: urls.map((url) => ({ url, width: info.width, height: info.height })),
    frames,
  };
}
