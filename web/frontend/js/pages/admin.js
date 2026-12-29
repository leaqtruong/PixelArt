import { apiUrl } from '../api.js';
import { initSite } from '../site.js';

const root = document.getElementById('admin-root');
const state = {
  user: null,
  tab: 'overview',
  search: '',
  busy: false,
  overview: null,
  users: [],
  generations: [],
  models: [],
  flags: [],
  tickets: [],
  audit: [],
  db: null,
  tables: {},
};

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function api(path, { method = 'GET', body } = {}) {
  return fetch(apiUrl(path), {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || `Request failed (${response.status})`);
    return data;
  });
}

function fmtDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function money(cents) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format((Number(cents) || 0) / 100);
}

function statusBadge(status) {
  const value = String(status || '').toLowerCase();
  const cls = ['completed', 'active', 'paid', 'ready', 'resolved'].includes(value) ? 'ok' : ['failed', 'suspended', 'deleted', 'urgent'].includes(value) ? 'danger' : 'warn';
  return `<span class="badge ${cls}">${esc(value || 'unknown')}</span>`;
}

const TABS = [
  ['overview', 'Overview'],
  ['users', 'Users'],
  ['generations', 'Generations'],
  ['models', 'Models'],
  ['flags', 'Feature flags'],
  ['tickets', 'Support'],
  ['audit', 'Audit log'],
  ['database', 'Database'],
];

function barChart(rows) {
  if (!rows || !rows.length) return '<div class="empty-note">No activity recorded in the last 14 days.</div>';
  const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  return `<div class="bar-chart" role="img" aria-label="Daily activity for the last 14 days">
    ${rows.map((row) => {
      const count = Number(row.count) || 0;
      const height = Math.max(3, Math.round((count / max) * 110));
      return `<div class="bar-col"><span class="bar-value">${count}</span><span class="bar-fill" style="height:${height}px"></span><span class="bar-label">${esc(String(row.day || '').slice(5))}</span></div>`;
    }).join('')}
  </div>`;
}

function tabOverview() {
  const o = state.overview;
  const stats = o.stats;
  return `
    <div class="stat-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      <div class="stat-card"><span class="stat-label">Users</span><span class="stat-value">${stats.users.total}</span><span class="stat-sub">${stats.users.active} active · +${stats.users.new_7d} this week</span></div>
      <div class="stat-card"><span class="stat-label">Generations</span><span class="stat-value">${stats.generations.total}</span><span class="stat-sub">${stats.generations.completed} completed · ${stats.generations.last_24h} in 24h</span></div>
      <div class="stat-card"><span class="stat-label">Assets</span><span class="stat-value">${stats.assets}</span><span class="stat-sub">Saved to studio libraries</span></div>
      <div class="stat-card"><span class="stat-label">Revenue</span><span class="stat-value">${money(stats.revenueCents)}</span><span class="stat-sub">${stats.activeSubscriptions} active subscriptions</span></div>
    </div>
    <div class="two-col section-gap">
      <section class="panel account-panel">
        <h2>Generations - last 14 days</h2>
        <p class="panel-intro">Daily generation volume across all accounts.</p>
        ${barChart(o.generationsByDay)}
        <div class="section-gap">
          <h3>Generations by kind</h3>
          <div class="account-actions" style="margin-top:10px">
            ${(o.generationsByKind || []).length ? o.generationsByKind.map((row) => `<span class="badge cyan">${esc(row.kind)}: ${row.count}</span>`).join('') : '<span class="muted">No generations yet.</span>'}
          </div>
        </div>
        <div class="section-gap">
          <h3>Sign-ups - last 14 days</h3>
          ${barChart(o.signupsByDay)}
        </div>
      </section>
      <div class="stack">
        <section class="panel account-panel">
          <h2>Operations</h2>
          <div class="account-actions" style="margin-top:12px">
            <span class="badge cyan">${o.db.engine}</span>
            <span class="badge gold">${o.db.totalTables} tables</span>
            <span class="badge">${o.db.schemas.length} schemas</span>
            <span class="badge ${stats.openTickets ? 'warn' : 'ok'}">${stats.openTickets} open tickets</span>
            <span class="badge ${stats.newContactMessages ? 'warn' : 'ok'}">${stats.newContactMessages} new messages</span>
          </div>
        </section>
        <section class="panel account-panel">
          <h2>Recent admin activity</h2>
          <p class="panel-intro">Latest entries from the audit trail.</p>
          ${(o.recentAudit || []).length ? `
            <div class="notice-list">
              ${o.recentAudit.map((row) => `
                <div class="notice-item">
                  <div><h4>${esc(row.action)}</h4><p>${esc(row.actor_email || 'system')}${row.entity_type ? ` · ${esc(row.entity_type)} ${esc(row.entity_id || '')}` : ''}</p></div>
                  <time>${fmtDateTime(row.created_at)}</time>
                </div>`).join('')}
            </div>` : '<div class="empty-note">No audit entries yet.</div>'}
        </section>
      </div>
    </div>`;
}

function tabUsers() {
  return `
    <section class="panel account-panel">
      <h2>Users</h2>
      <p class="panel-intro">Search accounts, change roles and suspend or reactivate access. Suspending a user revokes their active sessions.</p>
      <form id="user-search-form" class="inline-form">
        <label class="field"><span>Search users</span><input type="search" name="query" value="${esc(state.search)}" placeholder="Email, username or display name" maxlength="80"></label>
        <button type="submit" class="btn primary">Search</button>
      </form>
      <div class="section-gap">
        ${state.users.length ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Plan</th><th>Credits</th><th>Generations</th><th>Assets</th><th>Joined</th><th></th></tr></thead>
              <tbody>
                ${state.users.map((u) => `
                  <tr>
                    <td><strong style="color:var(--text)">${esc(u.display_name || u.username || 'Artist')}</strong><div class="wrap">${esc(u.email)}${u.username ? ` · @${esc(u.username)}` : ''}</div></td>
                    <td><select class="small-select" data-action="user-role" data-id="${Number(u.id)}" aria-label="Role for ${esc(u.email)}">
                      ${['customer', 'creator', 'support', 'admin'].map((role) => `<option value="${role}" ${u.role === role ? 'selected' : ''}>${role}</option>`).join('')}
                    </select></td>
                    <td>${statusBadge(u.status)}</td>
                    <td class="nowrap">${esc(u.plan || 'Starter')}</td>
                    <td class="nowrap">${Number(u.credits || 0)}</td>
                    <td class="nowrap">${Number(u.generations || 0)}</td>
                    <td class="nowrap">${Number(u.assets || 0)}</td>
                    <td class="nowrap">${fmtDate(u.created_at)}</td>
                    <td class="nowrap">
                      ${u.status === 'active'
                        ? `<button type="button" class="btn ghost small" data-action="user-status" data-id="${Number(u.id)}" data-status="suspended">Suspend</button>`
                        : `<button type="button" class="btn ghost small" data-action="user-status" data-id="${Number(u.id)}" data-status="active">Activate</button>`}
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<div class="empty-note">No users match that search.</div>'}
      </div>
    </section>`;
}

function tabGenerations() {
  return `
    <section class="panel account-panel">
      <h2>Generations</h2>
      <p class="panel-intro">The newest generation jobs across all accounts.</p>
      ${state.generations.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>User</th><th>Prompt</th><th>Kind</th><th>Size</th><th>Model</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>
              ${state.generations.map((g) => `
                <tr>
                  <td class="nowrap">${esc(g.user_email || 'Guest')}</td>
                  <td><div class="wrap">${esc(g.prompt || '')}</div></td>
                  <td class="nowrap">${esc(g.kind)}</td>
                  <td class="nowrap">${g.width || '?'} × ${g.height || '?'}</td>
                  <td class="nowrap">${esc(g.model || g.provider || '-')}</td>
                  <td>${statusBadge(g.status)}</td>
                  <td class="nowrap">${fmtDateTime(g.created_at)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '<div class="empty-note">No generations recorded yet.</div>'}
    </section>`;
}

function tabModels() {
  return `
    <section class="panel account-panel">
      <h2>Model registry</h2>
      <p class="panel-intro">Activate one LoRA per kind. Activating a model here marks it as the registry champion; restart the engine after switching the active file.</p>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Name</th><th>Version</th><th>Kind</th><th>Base model</th><th>Path</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${state.models.map((m) => `
              <tr>
                <td>${esc(m.name)}</td>
                <td class="nowrap">${esc(m.version || '-')}</td>
                <td class="nowrap">${esc(m.kind)}</td>
                <td><div class="wrap">${esc(m.base_model || '-')}</div></td>
                <td><div class="wrap mono">${esc(m.file_path || '-')}</div></td>
                <td>${m.active ? '<span class="badge ok">active</span>' : '<span class="badge">inactive</span>'}</td>
                <td>${m.active ? '' : `<button type="button" class="btn ghost small" data-action="model-activate" data-id="${Number(m.id)}">Activate</button>`}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="section-gap">
        <h3>Register a model</h3>
        <form id="model-form" class="form-grid" style="margin-top:12px">
          <label class="field"><span>Name</span><input type="text" name="name" maxlength="120" placeholder="PixelForge Pixel LoRA" required></label>
          <label class="field"><span>Version</span><input type="text" name="version" maxlength="40" placeholder="v7" required></label>
          <label class="field"><span>Kind</span><select name="kind"><option value="lora">LoRA</option><option value="checkpoint">Checkpoint</option><option value="vae">VAE</option><option value="embedding">Embedding</option></select></label>
          <label class="field"><span>Base model</span><input type="text" name="baseModel" maxlength="200" placeholder="stabilityai/stable-diffusion-xl-base-1.0"></label>
          <label class="field full"><span>File path</span><input type="text" name="filePath" maxlength="300" placeholder="training/output/lora_real_v7"></label>
          <label class="field full"><span>Notes</span><input type="text" name="notes" maxlength="500" placeholder="Dataset, resolution, steps"></label>
          <div class="full form-actions"><button type="submit" class="btn primary">Register model</button><span id="model-message" class="form-message hidden" role="status"></span></div>
        </form>
      </div>
    </section>`;
}

function tabFlags() {
  return `
    <section class="panel account-panel">
      <h2>Feature flags</h2>
      <p class="panel-intro">Control rollout of client and studio features. Changes are audited immediately.</p>
      ${state.flags.length ? `
        <div class="flag-list">
          ${state.flags.map((flag) => `
            <div class="flag-row">
              <div><strong>${esc(flag.key)}</strong><small>${esc(flag.description || '')}</small></div>
              <div class="flag-controls">
                <label class="check-inline"><input type="checkbox" data-action="flag-toggle" data-key="${esc(flag.key)}" ${flag.enabled ? 'checked' : ''}> Enabled</label>
                <label class="check-inline">Rollout <input type="number" min="0" max="100" step="5" value="${Number(flag.rollout_percent || 0)}" data-action="flag-rollout" data-key="${esc(flag.key)}" aria-label="Rollout percent for ${esc(flag.key)}">%</label>
              </div>
            </div>`).join('')}
        </div>` : '<div class="empty-note">No feature flags configured.</div>'}
    </section>`;
}

function tabTickets() {
  return `
    <section class="panel account-panel">
      <h2>Support tickets</h2>
      <p class="panel-intro">Customer requests and their current triage state.</p>
      ${state.tickets.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Ticket</th><th>Customer</th><th>Priority</th><th>Status</th><th>Messages</th><th>Updated</th></tr></thead>
            <tbody>
              ${state.tickets.map((t) => `
                <tr>
                  <td><div class="wrap">${esc(t.subject)}</div><span class="faint" style="font-size:var(--text-xs)">#${Number(t.id)} · ${esc(t.category || 'general')}</span></td>
                  <td class="nowrap">${esc(t.user_email || 'Guest')}</td>
                  <td><select class="small-select" data-action="ticket-priority" data-id="${Number(t.id)}" aria-label="Priority for ticket ${Number(t.id)}">
                    ${['low', 'normal', 'high', 'urgent'].map((p) => `<option value="${p}" ${t.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
                  </select></td>
                  <td><select class="small-select" data-action="ticket-status" data-id="${Number(t.id)}" aria-label="Status for ticket ${Number(t.id)}">
                    ${['open', 'pending', 'resolved', 'closed'].map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select></td>
                  <td class="nowrap">${Number(t.messages || 0)}</td>
                  <td class="nowrap">${fmtDateTime(t.updated_at)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '<div class="empty-note">No support tickets yet.</div>'}
    </section>`;
}

function tabAudit() {
  return `
    <section class="panel account-panel">
      <h2>Audit log</h2>
      <p class="panel-intro">Security-relevant actions across sign-in, account, admin and generation events.</p>
      ${state.audit.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Metadata</th></tr></thead>
            <tbody>
              ${state.audit.map((row) => `
                <tr>
                  <td class="nowrap">${fmtDateTime(row.created_at)}</td>
                  <td class="nowrap">${esc(row.actor_email || 'system')} <span class="faint">(${esc(row.actor_role || '-')})</span></td>
                  <td class="nowrap">${esc(row.action)}</td>
                  <td class="nowrap">${esc(row.entity_type || '-')} ${esc(row.entity_id || '')}</td>
                  <td><div class="wrap mono">${esc(JSON.stringify(row.metadata || {}))}</div></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '<div class="empty-note">No audit entries yet.</div>'}
    </section>`;
}

function tabDatabase() {
  const db = state.db;
  const grouped = state.tables || {};
  return `
    <section class="panel account-panel">
      <h2>Database</h2>
      <p class="panel-intro">${db ? `${esc(db.engine)} engine · ${db.totalTables} tables across ${db.schemas.length} schemas.` : 'Database metadata unavailable.'}</p>
      <div class="schema-grid">
        ${Object.entries(grouped).map(([schema, tables]) => `
          <article class="schema-card">
            <h3>${esc(schema)} <span>${tables.length} tables</span></h3>
            <p>${tables.map(esc).join(' · ')}</p>
          </article>`).join('')}
      </div>
    </section>`;
}

function renderPanel() {
  const panel = root.querySelector('#admin-tab-panel');
  if (!panel) return;
  if (state.tab === 'users') panel.innerHTML = tabUsers();
  else if (state.tab === 'generations') panel.innerHTML = tabGenerations();
  else if (state.tab === 'models') panel.innerHTML = tabModels();
  else if (state.tab === 'flags') panel.innerHTML = tabFlags();
  else if (state.tab === 'tickets') panel.innerHTML = tabTickets();
  else if (state.tab === 'audit') panel.innerHTML = tabAudit();
  else if (state.tab === 'database') panel.innerHTML = tabDatabase();
  else panel.innerHTML = tabOverview();
  bindPanel();
}

function renderAdmin() {
  root.innerHTML = `
    <section class="panel account-header">
      <div class="account-identity">
        <span class="avatar-initials" aria-hidden="true">PF</span>
        <div>
          <h1>PixelForge Admin</h1>
          <p>Signed in as ${esc(state.user.email)} · administrator</p>
        </div>
      </div>
      <div class="account-actions">
        <button type="button" class="btn ghost small" data-action="refresh">Refresh</button>
        <a class="btn ghost small" href="account.html">My account</a>
        <a class="btn ghost small" href="index.html">View site</a>
      </div>
    </section>

    <nav class="tabs" role="tablist" aria-label="Admin sections">
      ${TABS.map(([id, label]) => `<button type="button" role="tab" aria-selected="${state.tab === id}" class="tab-btn${state.tab === id ? ' active' : ''}" data-admin-tab="${id}">${label}</button>`).join('')}
    </nav>

    <div id="admin-tab-panel"></div>`;

  root.querySelectorAll('[data-admin-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      state.tab = button.dataset.adminTab;
      root.querySelectorAll('.tab-btn').forEach((b) => {
        const active = b.dataset.adminTab === state.tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderPanel();
    });
  });
  root.querySelectorAll('[data-action="refresh"]').forEach((button) => button.addEventListener('click', () => loadData(true)));
  renderPanel();
}

function setPanelMessage(id, text, type = 'success') {
  const node = root.querySelector(`#${id}`);
  if (!node) return;
  node.textContent = text;
  node.className = `form-message ${type}`;
}

async function loadData(showLoading = false) {
  if (state.busy) return;
  state.busy = true;
  if (showLoading) {
    root.querySelectorAll('[data-action="refresh"]').forEach((button) => { button.disabled = true; button.textContent = 'Refreshing…'; });
  }
  try {
    const [overview, users, generations, models, flags, tickets, audit, db] = await Promise.all([
      api('/api/admin/overview'),
      api(`/api/admin/users?query=${encodeURIComponent(state.search)}&limit=100`),
      api('/api/admin/generations?limit=100'),
      api('/api/admin/models'),
      api('/api/admin/feature-flags'),
      api('/api/admin/tickets'),
      api('/api/admin/audit?limit=100'),
      api('/api/admin/db'),
    ]);
    state.overview = overview;
    state.users = users.users || [];
    state.generations = generations.generations || [];
    state.models = models.models || [];
    state.flags = flags.flags || [];
    state.tickets = tickets.tickets || [];
    state.audit = audit.entries || [];
    state.db = db.db;
    state.tables = db.tables || {};
    renderAdmin();
  } catch (error) {
    if (error.message && /sign in|administrator/i.test(error.message)) renderDenied(error.message);
    else root.insertAdjacentHTML('afterbegin', `<div class="form-message error" role="alert">${esc(error.message)}</div>`);
  } finally {
    state.busy = false;
  }
}

function renderDenied(message) {
  root.innerHTML = `
    <section class="panel denied">
      <h1>Administrator access required</h1>
      <p>${esc(message || 'Sign in with an administrator account to open the PixelForge admin dashboard.')}</p>
      <a class="btn primary" href="account.html">Go to Account</a>
    </section>`;
}

function bindPanel() {
  root.querySelectorAll('[data-action="refresh"]').forEach((button) => button.addEventListener('click', () => loadData(true)));

  const searchForm = root.querySelector('#user-search-form');
  if (searchForm) {
    searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      state.search = String(new FormData(searchForm).get('query') || '').trim();
      loadData();
    });
  }

  root.querySelectorAll('[data-action="user-status"]').forEach((button) => {
    button.addEventListener('click', async () => {
      const nextStatus = button.dataset.status;
      if (nextStatus === 'suspended' && !window.confirm('Suspend this user and revoke their sessions?')) return;
      try {
        await api(`/api/admin/users/${button.dataset.id}`, { method: 'PATCH', body: { status: nextStatus } });
        await loadData();
      } catch (error) { window.alert(error.message); }
    });
  });

  root.querySelectorAll('[data-action="user-role"]').forEach((select) => {
    select.addEventListener('change', async () => {
      try {
        await api(`/api/admin/users/${select.dataset.id}`, { method: 'PATCH', body: { role: select.value } });
        await loadData();
      } catch (error) { window.alert(error.message); select.value = select.querySelector('option[selected]')?.value || select.value; }
    });
  });

  root.querySelectorAll('[data-action="model-activate"]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api(`/api/admin/models/${button.dataset.id}`, { method: 'PATCH', body: { active: true } });
        await loadData();
      } catch (error) { window.alert(error.message); }
    });
  });

  const modelForm = root.querySelector('#model-form');
  if (modelForm) {
    modelForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(modelForm).entries());
      try {
        await api('/api/admin/models', { method: 'POST', body: { ...data, active: false } });
        await loadData();
        setPanelMessage('model-message', 'Model registered.', 'success');
      } catch (error) { setPanelMessage('model-message', error.message, 'error'); }
    });
  }

  root.querySelectorAll('[data-action="flag-toggle"]').forEach((input) => {
    input.addEventListener('change', async () => {
      try {
        await api(`/api/admin/feature-flags/${encodeURIComponent(input.dataset.key)}`, { method: 'PATCH', body: { enabled: input.checked } });
        await loadData();
      } catch (error) { window.alert(error.message); input.checked = !input.checked; }
    });
  });

  root.querySelectorAll('[data-action="flag-rollout"]').forEach((input) => {
    input.addEventListener('change', async () => {
      try {
        await api(`/api/admin/feature-flags/${encodeURIComponent(input.dataset.key)}`, { method: 'PATCH', body: { rolloutPercent: Number(input.value) } });
        await loadData();
      } catch (error) { window.alert(error.message); }
    });
  });

  root.querySelectorAll('[data-action="ticket-status"]').forEach((select) => {
    select.addEventListener('change', async () => {
      try {
        await api(`/api/admin/tickets/${select.dataset.id}`, { method: 'PATCH', body: { status: select.value } });
        await loadData();
      } catch (error) { window.alert(error.message); }
    });
  });

  root.querySelectorAll('[data-action="ticket-priority"]').forEach((select) => {
    select.addEventListener('change', async () => {
      try {
        await api(`/api/admin/tickets/${select.dataset.id}`, { method: 'PATCH', body: { priority: select.value } });
        await loadData();
      } catch (error) { window.alert(error.message); }
    });
  });
}

async function boot() {
  initSite().catch(() => undefined);
  try {
    const me = await api('/api/auth/me');
    if (!me.user) return renderDenied('Sign in with an administrator account to open the PixelForge admin dashboard.');
    state.user = me.user;
    if (me.user.role !== 'admin') return renderDenied('Your account does not have administrator access.');
    await loadData();
  } catch (error) {
    renderDenied(error.message || 'Could not reach the PixelForge API.');
  }
}

boot();
