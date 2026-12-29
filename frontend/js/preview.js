import { $, clear, escapeHtml } from './dom.js';
import { state, subscribe, selectImage } from './state.js';
import { toast } from './toast.js';
import { assetUrl, apiUrl } from './api.js';

const ZOOMS = [1, 2, 4, 8];
const FRAME_MS = 160;

let lastSelected;
let currentZoom = 4;
let frames = [];
let frameIndex = 0;
let timer = null;

export function initPreview() {
  for (const button of document.querySelectorAll('#zoom-group button')) {
    button.addEventListener('click', () => {
      currentZoom = Number(button.dataset.zoom);
      applyZoom();
      markZoom();
    });
  }

  subscribe((next) => {
    if (next.selected !== lastSelected) {
      lastSelected = next.selected;
      render(next.selected);
    }
  });

  render(state.selected);
}

function render(item) {
  stopAnimation();

  const image = $('#preview-image');
  const empty = $('#empty-state');
  const downloads = $('#download-group');
  const downloadPng = $('#download-png');
  const downloadJpg = $('#download-jpg');
  const meta = $('#preview-meta');
  const strip = $('#frame-strip');

  if (!item) {
    image.classList.add('hidden');
    image.removeAttribute('src');
    image.removeAttribute('width');
    image.removeAttribute('height');
    empty.classList.remove('hidden');
    downloads.classList.add('hidden');
    meta.textContent = 'No image selected';
    strip.classList.add('hidden');
    clear(strip);
    return;
  }

  image.classList.remove('hidden');
  empty.classList.add('hidden');
  image.width = item.width;
  image.height = item.height;
  image.alt = item.prompt || 'Selected pixel art';

  image.onerror = () => {
    image.onerror = null;
    selectImage(null);
    toast('That image is no longer on disk.', 'warn');
  };

  frames = Array.isArray(item.frames) && item.frames.length ? item.frames : [item.url];
  frameIndex = 0;
  image.src = assetUrl(frames[0]);

  if (frames.length > 1) {
    renderStrip(item);
    startAnimation();
  } else {
    strip.classList.add('hidden');
    clear(strip);
  }

  const palette = state.palettes.find((entry) => entry.id === item.palette);
  const paletteLabel = item.palette && item.palette !== 'none' ? (palette?.name || item.palette) : 'Auto palette';
  const prompt = item.prompt && !['Image to pixel art', 'Background removed', 'Color reduced'].includes(item.prompt)
    ? item.prompt
    : '';
  const bits = [
    `<strong>${item.width} × ${item.height}</strong>`,
    escapeHtml(item.model || item.provider || 'pixel art'),
    escapeHtml(paletteLabel),
    frames.length > 1 ? `${frames.length} frames` : '',
    prompt ? escapeHtml(prompt) : '',
  ].filter(Boolean);
  meta.innerHTML = bits.join(' · ');

  const relativeFile = item.file || String(item.url || '').replace(/^\/outputs\//, '');
  const baseName = `pixel-${item.width}x${item.height}`;
  downloadPng.href = assetUrl(item.url);
  downloadPng.download = `${baseName}.png`;
  downloadJpg.href = apiUrl(`/api/download?file=${encodeURIComponent(relativeFile)}&format=jpg&name=${encodeURIComponent(baseName)}`);
  downloadJpg.download = `${baseName}.jpg`;
  downloads.classList.remove('hidden');

  currentZoom = chooseZoom(item.width);
  applyZoom();
  markZoom();
}

function renderStrip(item) {
  const strip = $('#frame-strip');
  strip.classList.remove('hidden');
  clear(strip);

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'play-toggle';
  play.textContent = '⏸';
  play.title = 'Play / pause';
  play.addEventListener('click', () => {
    const running = timer !== null;
    if (running) {
      stopAnimation();
      play.textContent = '▶';
    } else {
      startAnimation();
      play.textContent = '⏸';
    }
  });
  strip.appendChild(play);

  frames.forEach((url, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.index = String(index);
    button.title = item.frameLabels?.[index] || `Frame ${index + 1}`;
    button.classList.toggle('active', index === frameIndex);
    const thumb = document.createElement('img');
    thumb.src = assetUrl(url);
    thumb.alt = button.title;
    button.appendChild(thumb);
    button.addEventListener('click', () => {
      stopAnimation();
      play.textContent = '▶';
      showFrame(index);
    });
    strip.appendChild(button);
  });
}

function startAnimation() {
  stopAnimation();
  if (frames.length < 2) return;
  timer = window.setInterval(() => showFrame((frameIndex + 1) % frames.length), FRAME_MS);
}

function stopAnimation() {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

function showFrame(index) {
  frameIndex = index;
  const image = $('#preview-image');
  if (frames[index]) image.src = assetUrl(frames[index]);
  for (const button of document.querySelectorAll('#frame-strip button[data-index]')) {
    button.classList.toggle('active', Number(button.dataset.index) === index);
  }
}

function chooseZoom(width) {
  const stage = $('#preview-stage');
  const available = Math.max(200, Math.min(stage.clientWidth - 48, 520));
  let best = 1;
  for (const zoom of ZOOMS) {
    if (width * zoom <= available) best = zoom;
  }
  return best;
}

function applyZoom() {
  const image = $('#preview-image');
  if (!state.selected) return;
  image.style.width = `${state.selected.width * currentZoom}px`;
  image.style.maxWidth = currentZoom > 1 ? 'none' : '100%';
}

function markZoom() {
  for (const button of document.querySelectorAll('#zoom-group button')) {
    const active = Number(button.dataset.zoom) === currentZoom;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}
