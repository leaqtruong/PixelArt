import { $, clear } from './dom.js';
import { state, setState, selectImage, subscribe } from './state.js';
import { api, assetUrl } from './api.js';
import { toast } from './toast.js';
import { getParam, setParam } from './url-state.js';

const FILTERS = ['all', 'character', 'background', 'other'];
const EMPTY_FILTER_TEXT = {
  character: 'No characters yet. Open the Character tool to generate a sprite.',
  background: 'No backgrounds yet. Open the Background tool to generate a scene.',
  other: 'No tool creations yet. Animations, tilesets, conversions and utilities appear here.',
};

let lastGallery = null;
let lastSelectedId = null;
let lastFilter = null;

export function initGallery() {
  const requested = getParam('kind');
  const filter = FILTERS.includes(requested) ? requested : 'all';
  state.galleryFilter = filter;

  for (const button of document.querySelectorAll('#gallery-filters button')) {
    button.addEventListener('click', () => {
      const kind = button.dataset.kind;
      if (!FILTERS.includes(kind)) return;
      setState({ galleryFilter: kind });
      setParam('kind', kind, 'all');
      syncFilterButtons();
    });
  }
  syncFilterButtons();

  subscribe((next) => {
    if (next.gallery !== lastGallery || next.galleryFilter !== lastFilter) {
      lastGallery = next.gallery;
      lastFilter = next.galleryFilter;
      render(next.gallery, next.galleryFilter);
    }
    if (next.selected?.id !== lastSelectedId) {
      lastSelectedId = next.selected?.id || null;
      updateSelection();
    }
  });
  render(state.gallery, state.galleryFilter);
}

export async function refreshGallery() {
  const { items } = await api.getGallery();
  setState({ gallery: items });
  return items;
}

export function kindOf(item) {
  if (item.kind === 'background' || item.mode === 'background') return 'background';
  if (item.kind === 'character' || item.mode === 'text') return 'character';
  return 'other';
}

export function kindLabel(item) {
  const kind = kindOf(item);
  if (kind === 'background') return 'Background';
  if (kind === 'character') return 'Character';
  const raw = item.tool || item.mode || 'Asset';
  return String(raw).charAt(0).toUpperCase() + String(raw).slice(1);
}

function matches(item, filter) {
  return filter === 'all' || kindOf(item) === filter;
}

function syncFilterButtons() {
  for (const button of document.querySelectorAll('#gallery-filters button')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === state.galleryFilter));
  }
}

function render(items, filter = 'all') {
  const host = $('#gallery');
  clear(host);
  const visible = items.filter((item) => matches(item, filter));
  const count = $('#gallery-count');
  count.textContent = filter === 'all'
    ? `${items.length} asset${items.length === 1 ? '' : 's'}`
    : `${visible.length} of ${items.length}`;

  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'gallery-empty';
    empty.textContent = items.length
      ? (EMPTY_FILTER_TEXT[filter] || 'Nothing matches this filter.')
      : 'Generated sprites, backgrounds, animations and tilesets appear here.';
    host.appendChild(empty);
    return;
  }

  for (const item of visible) host.appendChild(createCard(item));
  updateSelection();
}

function createCard(item) {
  const card = document.createElement('article');
  card.className = 'gallery-card';
  card.dataset.id = item.id;

  const select = document.createElement('button');
  select.type = 'button';
  select.className = 'gallery-select';
  select.setAttribute('aria-label', `Select ${kindLabel(item).toLowerCase()} asset, ${item.width} by ${item.height}`);
  select.setAttribute('aria-pressed', String(state.selected?.id === item.id));

  const image = document.createElement('img');
  image.src = assetUrl(item.url);
  image.alt = item.prompt || `${kindLabel(item)} pixel art asset`;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.width = item.width || 64;
  image.height = item.height || 64;

  const kind = document.createElement('span');
  kind.className = 'card-kind';
  kind.textContent = kindLabel(item);

  const tag = document.createElement('span');
  tag.className = 'card-tag';
  tag.textContent = item.frames?.length > 1
    ? `${item.width}px · ${item.frames.length}f`
    : `${item.width}px`;

  select.append(image, kind, tag);
  select.addEventListener('click', () => selectImage(item));

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'card-delete';
  remove.title = 'Delete asset';
  remove.setAttribute('aria-label', `Delete ${kindLabel(item).toLowerCase()} asset`);
  remove.textContent = '×';

  remove.addEventListener('click', async () => {
    if (!window.confirm('Delete this asset? This cannot be undone.')) return;
    try {
      await api.deleteGallery(item.id);
      if (state.selected?.id === item.id) selectImage(null);
      await refreshGallery();
      toast('Asset deleted.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  card.append(select, remove);
  return card;
}

function updateSelection() {
  const selectedId = state.selected?.id || null;
  for (const card of document.querySelectorAll('.gallery-card')) {
    const selected = card.dataset.id === selectedId;
    card.classList.toggle('selected', selected);
    const button = card.querySelector('.gallery-select');
    if (button) button.setAttribute('aria-pressed', String(selected));
  }
}
