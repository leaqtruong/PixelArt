import { api } from '../api.js';
import { state, setState } from '../state.js';
import { toast } from '../toast.js';
import { clear } from '../dom.js';
import { createResultCard, createInstalledCard } from '../civitai-cards.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const civitaiTool = {
  id: 'civitai',
  label: 'Civitai',
  glyph: '☁',
  title: 'Civitai models & styles',
  blurb: 'Search Civitai for SDXL checkpoints and style LoRAs, save them to the studio, then select them in Character or Background.',
  custom: true,
  mount(container) {
    mountPanel(container);
  },
};

function field(label, control, hint) {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  const text = document.createElement('span');
  text.textContent = label;
  wrap.appendChild(text);
  wrap.appendChild(control);
  if (hint) {
    const note = document.createElement('span');
    note.className = 'hint';
    note.textContent = hint;
    wrap.appendChild(note);
  }
  return wrap;
}

function mountPanel(container) {
  const panel = document.createElement('div');
  panel.className = 'civitai-panel';

  const searchForm = document.createElement('form');
  searchForm.className = 'civitai-search tool-form';
  searchForm.noValidate = true;

  const queryInput = document.createElement('input');
  queryInput.type = 'text';
  queryInput.placeholder = 'Search Civitai or paste a model URL…';
  queryInput.value = 'pixel art';
  queryInput.autocomplete = 'off';
  queryInput.setAttribute('aria-label', 'Search Civitai');

  const typeSelect = document.createElement('select');
  typeSelect.setAttribute('aria-label', 'Model type');
  for (const [value, label] of [['lora', 'Style LoRA'], ['checkpoint', 'Checkpoint']]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    typeSelect.appendChild(option);
  }

  const sortSelect = document.createElement('select');
  sortSelect.setAttribute('aria-label', 'Sort order');
  for (const label of ['Highest Rated', 'Most Downloaded', 'Newest']) {
    const option = document.createElement('option');
    option.value = label;
    option.textContent = label;
    sortSelect.appendChild(option);
  }

  const searchButton = document.createElement('button');
  searchButton.type = 'submit';
  searchButton.className = 'btn primary run-btn';
  searchButton.textContent = 'Search Civitai';

  const row = document.createElement('div');
  row.className = 'grid-2';
  row.append(field('Type', typeSelect), field('Sort', sortSelect));

  const suggestions = document.createElement('div');
  suggestions.className = 'civitai-suggestions';
  suggestions.setAttribute('aria-label', 'Suggested searches');
  for (const term of ['pixel art', 'sprite', 'RPG', 'environment', 'UI icons']) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = term;
    chip.addEventListener('click', () => {
      queryInput.value = term;
      performSearch({ append: false, cursor: null });
    });
    suggestions.appendChild(chip);
  }

  searchForm.append(
    field('Search', queryInput, 'Paste a civitai.com/models/… URL to jump straight to a model.'),
    suggestions,
    row,
    searchButton,
  );

  const status = document.createElement('div');
  status.className = 'civitai-status';
  status.setAttribute('role', 'status');

  const resultsHost = document.createElement('div');
  resultsHost.className = 'civitai-grid';

  const moreWrap = document.createElement('div');
  moreWrap.className = 'civitai-more';

  const installedHead = document.createElement('div');
  installedHead.className = 'section-head civitai-installed-head';
  const installedTitle = document.createElement('h2');
  installedTitle.textContent = 'Installed models';
  const installedCount = document.createElement('span');
  installedHead.append(installedTitle, installedCount);

  const installedHost = document.createElement('div');
  installedHost.className = 'civitai-installed';

  panel.append(searchForm, status, resultsHost, moreWrap, installedHead, installedHost);
  container.appendChild(panel);

  let results = [];
  let nextCursor = null;
  let searching = false;

  const isInstalled = (versionId) => (state.civitaiModels || [])
    .some((model) => String(model.versionId) === String(versionId));

  const renderInstalled = () => {
    const models = state.civitaiModels || [];
    installedCount.textContent = `${models.length} installed`;
    clear(installedHost);
    if (!models.length) {
      const empty = document.createElement('div');
      empty.className = 'civitai-empty';
      empty.textContent = 'Nothing installed yet. Download an SDXL checkpoint or style LoRA above - it will appear in the Character and Background tools automatically.';
      installedHost.appendChild(empty);
      return;
    }
    for (const model of models) {
      installedHost.appendChild(createInstalledCard(model, { onRemove: removeModel }));
    }
  };

  const renderResults = () => {
    clear(resultsHost);
    clear(moreWrap);
    if (!results.length) return;
    for (const item of results) {
      resultsHost.appendChild(createResultCard(item, {
        isInstalled,
        onInstall: installModel,
        onError: (error) => toast(error.message, 'error'),
      }));
    }
    if (nextCursor) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'mini-btn';
      more.textContent = 'Load more';
      more.addEventListener('click', () => performSearch({ append: true, cursor: nextCursor }));
      moreWrap.appendChild(more);
    }
  };

  const pollInstall = async (jobId, setProgress) => {
    const startedAt = Date.now();
    while (true) {
      await sleep(1000);
      const job = await api.getJob(jobId);
      if (job.status === 'completed' || job.status === 'failed') return job;
      const message = job.progress?.[job.progress.length - 1]?.message || '';
      const pct = message.match(/\((\d+)%\)/);
      if (pct) setProgress(`Downloading ${pct[1]}%…`, Number(pct[1]));
      else if (/Downloading/i.test(message)) setProgress('Downloading…', 0);
      else setProgress('Working…', null);
      if (Date.now() - startedAt > 30 * 60 * 1000) {
        throw new Error('Timed out waiting for the Civitai download.');
      }
    }
  };

  async function refreshModels() {
    const data = await api.civitai.models();
    setState({ civitaiModels: data.models || [] });
    renderInstalled();
    return data.models || [];
  }

  async function installModel(item, version, setProgress) {
    const started = await api.civitai.install({ modelId: item.id, versionId: version.id });
    const job = await pollInstall(started.jobId, setProgress);
    if (job.status !== 'completed') {
      throw new Error(job.error?.message || 'Civitai install failed.');
    }
    await refreshModels();
    renderResults();
    const installed = job.meta?.model;
    toast(
      `Installed ${installed?.name || item.name}. Select it in the Character or Background tool.`,
      'success',
      6000,
    );
  }

  async function removeModel(model) {
    if (!window.confirm(`Remove "${model.name}" from installed models?`)) return;
    try {
      await api.civitai.remove(model.id);
      await refreshModels();
      renderResults();
      toast('Model removed.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function performSearch({ append = false, cursor = null } = {}) {
    if (searching) return;
    searching = true;
    searchButton.disabled = true;
    if (!append) {
      results = [];
      nextCursor = null;
      clear(resultsHost);
      clear(moreWrap);
    }
    status.textContent = append ? 'Loading more…' : 'Searching Civitai…';
    try {
      const data = await api.civitai.search({
        query: queryInput.value.trim(),
        type: typeSelect.value,
        sort: sortSelect.value,
        cursor,
        limit: 12,
      });
      results = append ? [...results, ...data.items] : data.items;
      nextCursor = data.nextCursor || null;
      status.textContent = results.length
        ? `${results.length} result${results.length === 1 ? '' : 's'}`
        : 'No SDXL-compatible results found. Try another search or paste a Civitai model URL.';
      renderResults();
    } catch (error) {
      status.textContent = '';
      toast(error.message, 'error', 8000);
    } finally {
      searching = false;
      searchButton.disabled = false;
    }
  }

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    performSearch({ append: false, cursor: null });
  });

  renderInstalled();
  performSearch({ append: false, cursor: null });
}
