function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function formatCount(value) {
  const n = Number(value) || 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function typeLabel(type) {
  return type === 'checkpoint' ? 'Checkpoint' : 'LoRA';
}

function addPreview(host, url, alt) {
  if (!url) {
    host.classList.add('empty');
    host.textContent = 'No preview';
    return;
  }
  const image = document.createElement('img');
  image.src = url;
  image.alt = alt;
  image.width = 256;
  image.height = 256;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    image.remove();
    host.classList.add('empty');
    host.textContent = 'No preview';
  });
  host.appendChild(image);
}

export function createResultCard(item, { isInstalled, onInstall, onError }) {
  const card = el('article', 'civitai-card');
  const preview = el('div', 'civitai-preview');
  addPreview(preview, item.versions[0]?.previewUrl, item.name);
  card.appendChild(preview);

  const body = el('div', 'civitai-card-body');
  const head = el('div', 'civitai-card-head');
  head.append(el('strong', 'civitai-name', item.name), el('span', `civitai-badge ${item.type}`, typeLabel(item.type)));
  body.appendChild(head);

  const meta = el('div', 'civitai-meta');
  const description = item.description ? el('p', 'civitai-desc', item.description) : null;
  if (description) {
    description.title = item.description;
    body.appendChild(description);
  }

  const versionSelect = el('select', 'civitai-select');
  versionSelect.setAttribute('aria-label', `${item.name} version`);
  for (const version of item.versions) {
    const option = document.createElement('option');
    option.value = String(version.id);
    option.textContent = `${version.name} · ${version.baseModel}`;
    versionSelect.appendChild(option);
  }
  if (item.versions.length > 1) body.appendChild(versionSelect);

  const triggers = el('div', 'civitai-triggers hidden');
  const fileLine = el('div', 'civitai-file');
  const progress = el('div', 'civitai-progress hidden');
  const progressBar = document.createElement('span');
  progress.appendChild(progressBar);
  const button = el('button', 'btn primary small civitai-install', 'Download');
  button.type = 'button';

  const currentVersion = () => item.versions[versionSelect.selectedIndex] || item.versions[0];

  const resetProgress = () => {
    progress.classList.add('hidden');
    progressBar.style.width = '0%';
  };

  const refresh = () => {
    const version = currentVersion();
    if (!version) return;
    resetProgress();
    meta.textContent = [
      item.creator ? `by ${item.creator}` : '',
      version.baseModel,
      item.stats?.downloads ? `${formatCount(item.stats.downloads)} downloads` : '',
    ].filter(Boolean).join(' · ');
    fileLine.textContent = `${formatBytes(version.file.sizeKB * 1024)} · ${version.file.name}`;
    if (version.trainedWords?.length) {
      triggers.textContent = `Triggers: ${version.trainedWords.slice(0, 3).join(', ')}`;
      triggers.title = version.trainedWords.join(', ');
      triggers.classList.remove('hidden');
    } else {
      triggers.textContent = '';
      triggers.classList.add('hidden');
    }
    if (isInstalled(version.id)) {
      button.disabled = true;
      button.textContent = 'Installed';
    } else {
      button.disabled = false;
      button.textContent = 'Download';
    }
  };

  versionSelect.addEventListener('change', refresh);
  button.addEventListener('click', async () => {
    const version = currentVersion();
    if (!version || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Starting…';
    resetProgress();
    try {
      await onInstall(item, version, (label, pct) => {
        button.textContent = label;
        if (typeof pct === 'number') {
          progress.classList.remove('hidden');
          progressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
        }
      });
    } catch (error) {
      onError?.(error);
      refresh();
    }
  });

  body.append(meta, triggers, fileLine, progress, button);
  card.appendChild(body);
  refresh();
  return card;
}

export function createInstalledCard(model, { onRemove }) {
  const card = el('article', 'civitai-card installed');
  const preview = el('div', 'civitai-preview small');
  addPreview(preview, model.previewUrl, model.name);
  card.appendChild(preview);

  const body = el('div', 'civitai-card-body');
  const head = el('div', 'civitai-card-head');
  head.append(el('strong', 'civitai-name', model.name), el('span', `civitai-badge ${model.type}`, typeLabel(model.type)));
  body.appendChild(head);

  const meta = el('div', 'civitai-meta', [
    model.versionName,
    model.baseModel,
    model.sizeBytes ? formatBytes(model.sizeBytes) : '',
  ].filter(Boolean).join(' · '));
  body.appendChild(meta);

  if (model.trainedWords?.length) {
    const triggers = el('div', 'civitai-triggers', `Triggers: ${model.trainedWords.slice(0, 3).join(', ')}`);
    triggers.title = model.trainedWords.join(', ');
    body.appendChild(triggers);
  }

  const file = el('div', 'civitai-file', model.relativePath || model.fileName || '');
  body.appendChild(file);

  const actions = el('div', 'civitai-actions');
  const remove = el('button', 'btn ghost small', 'Remove');
  remove.type = 'button';
  remove.addEventListener('click', () => onRemove(model));
  actions.appendChild(remove);
  body.appendChild(actions);

  card.appendChild(body);
  return card;
}
