import { $, clear } from './dom.js';
import { setState } from './state.js';

export function renderProviderStatus(providers) {
  const host = $('#provider-status');
  if (!host) return;
  clear(host);
  for (const provider of providers) {
    const chip = document.createElement('span');
    chip.className = `status-chip ${provider.available ? 'ready' : 'idle'}`;
    chip.title = provider.description || '';
    chip.setAttribute('aria-label', `${provider.name}: ${provider.available ? 'ready' : 'not ready'}`);
    const dot = document.createElement('span');
    dot.className = 'status-dot';
    dot.setAttribute('aria-hidden', 'true');
    const label = document.createElement('strong');
    label.textContent = provider.name;
    const status = document.createElement('span');
    status.className = 'sr-only';
    status.textContent = provider.available ? 'ready' : 'not ready';
    chip.append(dot, label, status);
    host.appendChild(chip);
  }
}

export function setBusy(busy, button) {
  setState({ busy });
  const target = button || document.querySelector('.run-btn');
  if (!target) return;
  target.setAttribute('aria-busy', String(Boolean(busy)));
  if (busy) {
    target.dataset.label = target.textContent;
    target.disabled = true;
    target.textContent = 'Working…';
  } else {
    target.disabled = false;
    target.textContent = target.dataset.label || 'Generate';
  }
}

export function showStatus(message) {
  const host = $('#job-status');
  if (!host) return;
  host.classList.remove('hidden');
  $('#job-status-text').textContent = message || 'Working…';
}

export function hideStatus() {
  $('#job-status')?.classList.add('hidden');
}
