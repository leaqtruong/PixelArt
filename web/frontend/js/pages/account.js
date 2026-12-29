import { apiUrl } from '../api.js';
import { initSite } from '../site.js';

const root = document.getElementById('account-root');
const state = {
  user: null,
  account: null,
  tab: 'overview',
  authMode: new URLSearchParams(window.location.search).get('mode') === 'register' ? 'register' : 'login',
  authError: '',
  authNotice: '',
  keyReveal: null,
  generations: null,
  busy: false,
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
    if (!response.ok) {
      const message = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || `Request failed (${response.status})`;
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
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

function fmtDuration(ms) {
  if (!ms && ms !== 0) return '-';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function money(cents, currency = 'USD') {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format((Number(cents) || 0) / 100);
}

function modelLabel(value) {
  return String(value || '').replace(/^lora_real_/, 'PixelForge ').replace(/^lora_/, 'PixelForge ');
}

function statusBadge(status) {
  const value = String(status || '').toLowerCase();
  const cls = ['completed', 'active', 'paid', 'ready'].includes(value) ? 'ok' : ['failed', 'suspended', 'deleted'].includes(value) ? 'danger' : 'warn';
  return `<span class="badge ${cls}">${esc(value || 'unknown')}</span>`;
}

function roleBadge(role) {
  return `<span class="badge ${role === 'admin' ? 'gold' : role === 'creator' ? 'cyan' : ''}">${esc(role || 'customer')}</span>`;
}

function initials(account) {
  const name = account.displayName || account.username || account.email || 'PF';
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'PF';
}

/* ---------------- Auth view ---------------- */

function renderAuth() {
  const isLogin = state.authMode === 'login';
  root.innerHTML = `
    <div class="auth-layout">
      <section class="panel auth-card" aria-labelledby="auth-heading">
        <h1 id="auth-heading">${isLogin ? 'Welcome back to PixelForge' : 'Create your PixelForge account'}</h1>
        <p>${isLogin ? 'Sign in to sync your generations, API keys and AI provider settings across the studio and the desktop client.' : 'Get 50 free credits, cloud history, API keys and access to the PixelForge desktop client.'}</p>
        <div class="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected="${isLogin}" class="${isLogin ? 'active' : ''}" data-auth-tab="login">Sign in</button>
          <button type="button" role="tab" aria-selected="${!isLogin}" class="${!isLogin ? 'active' : ''}" data-auth-tab="register">Create account</button>
        </div>
        <form id="auth-form" class="stack" novalidate>
          ${isLogin ? '' : `
          <div class="form-grid">
            <label class="field"><span>Display name</span><input type="text" name="displayName" autocomplete="name" maxlength="80" placeholder="Pixel Artist" required></label>
            <label class="field"><span>Username <span class="faint">(optional)</span></span><input type="text" name="username" autocomplete="username" maxlength="24" pattern="[a-z0-9_]{3,24}" placeholder="pixel_artist"></label>
          </div>`}
          <label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required></label>
          <label class="field"><span>Password</span><input type="password" name="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" minlength="8" maxlength="128" placeholder="${isLogin ? 'Your password' : 'At least 8 characters, letters and numbers'}" required></label>
          ${isLogin ? '' : `
          <label class="field"><span>Confirm password</span><input type="password" name="confirmPassword" autocomplete="new-password" minlength="8" maxlength="128" placeholder="Repeat your password" required></label>`}
          <div id="auth-message" class="form-message${state.authError ? ' error' : state.authNotice ? ' success' : ' hidden'}" role="status">${esc(state.authError || state.authNotice)}</div>
          <div class="form-actions">
            <button type="submit" class="btn primary" id="auth-submit">${isLogin ? 'Sign in' : 'Create account'}</button>
            <a class="btn ghost" href="index.html">Back to home</a>
          </div>
        </form>
      </section>

      <aside class="panel auth-side" aria-labelledby="auth-side-heading">
        <h2 id="auth-side-heading">One account, every PixelForge surface.</h2>
        <ul>
          <li>Cloud generation history and private asset library.</li>
          <li>Bring your own AI provider keys for the desktop client, stored encrypted.</li>
          <li>Personal API keys for scripts, pipelines and integrations.</li>
          <li>Plans and credits that scale from solo artists to studios.</li>
        </ul>
        <p class="auth-note">Administrators can manage users, models, feature flags, support and database health from the PixelForge admin dashboard.</p>
      </aside>
    </div>`;

  root.querySelectorAll('[data-auth-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      state.authMode = button.dataset.authTab;
      state.authError = '';
      state.authNotice = '';
      renderAuth();
    });
  });

  const form = root.querySelector('#auth-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.busy) return;
    const data = Object.fromEntries(new FormData(form).entries());
    const message = root.querySelector('#auth-message');
    const submit = root.querySelector('#auth-submit');
    state.authError = '';
    state.authNotice = '';
    if (!data.email || !data.password) {
      state.authError = 'Email and password are required.';
      return renderAuth();
    }
    if (!isLogin) {
      if (!data.displayName || !data.displayName.trim()) { state.authError = 'Enter a display name.'; return renderAuth(); }
      if (data.username && !/^[a-z0-9_]{3,24}$/.test(data.username)) { state.authError = 'Username must be 3-24 characters: letters, numbers, underscore.'; return renderAuth(); }
      if (data.password !== data.confirmPassword) { state.authError = 'Passwords do not match.'; return renderAuth(); }
    }
    state.busy = true;
    submit.disabled = true;
    submit.textContent = isLogin ? 'Signing in…' : 'Creating account…';
    try {
      if (isLogin) {
        const result = await api('/api/auth/login', { method: 'POST', body: { email: data.email, password: data.password } });
        state.account = result.account;
        state.user = result.user;
      } else {
        const result = await api('/api/auth/register', {
          method: 'POST',
          body: { email: data.email, password: data.password, displayName: data.displayName, username: data.username || undefined },
        });
        state.account = result.account;
        state.user = result.user;
      }
      state.tab = 'overview';
      state.keyReveal = null;
      state.generations = null;
      state.busy = false;
      renderAccount();
    } catch (error) {
      state.busy = false;
      state.authError = error.message;
      state.authNotice = '';
      renderAuth();
    }
  });
}

/* ---------------- Account dashboard ---------------- */

const TABS = [
  ['overview', 'Overview'],
  ['generations', 'Generations'],
  ['apikeys', 'API keys'],
  ['ai', 'AI providers'],
  ['preferences', 'Preferences'],
  ['profile', 'Profile & security'],
];

function statCards(account) {
  const plan = account.plan;
  return `
    <div class="stat-grid">
      <div class="stat-card"><span class="stat-label">Credits</span><span class="stat-value">${Number(account.credits?.balance || 0)}</span><span class="stat-sub">${Number(account.credits?.lifetime_spent || 0)} used</span></div>
      <div class="stat-card"><span class="stat-label">Plan</span><span class="stat-value">${esc(plan?.name || 'Starter')}</span><span class="stat-sub">${plan ? `${Number(plan.generation_quota || 0).toLocaleString()} / period` : 'Free access'}</span></div>
      <div class="stat-card"><span class="stat-label">Generations</span><span class="stat-value">${Number(account.counts?.generations || 0)}</span><span class="stat-sub">All time</span></div>
      <div class="stat-card"><span class="stat-label">Assets</span><span class="stat-value">${Number(account.counts?.assets || 0)}</span><span class="stat-sub">Saved to library</span></div>
      <div class="stat-card"><span class="stat-label">API keys</span><span class="stat-value">${Number(account.counts?.apiKeys || 0)}</span><span class="stat-sub">Active keys</span></div>
      <div class="stat-card"><span class="stat-label">Alerts</span><span class="stat-value">${Number(account.counts?.unreadNotifications || 0)}</span><span class="stat-sub">Unread</span></div>
    </div>`;
}

function generationRows(generations) {
  if (!generations.length) return '<div class="empty-note">No generations yet. Open the Character or Background studio to create your first asset.</div>';
  return `
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th>Prompt</th><th>Kind</th><th>Size</th><th>Model</th><th>Status</th><th>Duration</th><th>Created</th></tr></thead>
        <tbody>
          ${generations.map((g) => `
            <tr>
              <td><div class="wrap">${esc(g.prompt || 'Untitled')}</div></td>
              <td class="nowrap">${esc(g.kind)}</td>
              <td class="nowrap">${g.width || '?'} × ${g.height || '?'}</td>
              <td class="nowrap">${esc(modelLabel(g.model) || g.provider || '-')}</td>
              <td>${statusBadge(g.status)}</td>
              <td class="nowrap">${fmtDuration(g.durationMs ?? g.duration_ms)}</td>
              <td class="nowrap">${fmtDateTime(g.createdAt || g.created_at)}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

function tabOverview(account) {
  const last = account.recentGenerations || [];
  const notifications = account.notifications || [];
  const plan = account.plan;
  const usage = account.usageByKind || [];
  const maxUsage = Math.max(1, ...usage.map((u) => u.count));
  return `
    <div class="two-col">
      <section class="panel account-panel">
        <h2>Recent generations</h2>
        <p class="panel-intro">The latest assets created while signed in to this account.</p>
        ${generationRows(last)}
        <div class="form-actions"><button class="btn ghost small" type="button" data-tab="generations">View all generations</button></div>
      </section>

      <div class="stack">
        <section class="panel account-panel">
          <h2>Plan &amp; credits</h2>
          <p class="panel-intro">${esc(plan?.name || 'Starter')} plan${plan?.current_period_end ? ` · renews ${fmtDate(plan.current_period_end)}` : ''}</p>
          <div class="stack" style="gap:8px">
            <div class="progress-list">
              ${usage.length ? usage.map((u) => `
                <div class="progress-row">
                  <span>${esc(u.kind)}</span>
                  <span class="progress-track"><span class="progress-fill" style="width:${Math.round((u.count / maxUsage) * 100)}%"></span></span>
                  <span>${u.count}</span>
                </div>`).join('') : '<span class="muted">No generation activity yet.</span>'}
            </div>
            <p class="muted" style="font-size:var(--text-sm)">Credit balance: <strong style="color:var(--gold)">${Number(account.credits?.balance || 0)}</strong></p>
          </div>
        </section>

        <section class="panel account-panel">
          <h2>Notifications</h2>
          <p class="panel-intro">Account updates and product announcements.</p>
          ${notifications.length ? `
            <div class="notice-list">
              ${notifications.slice(0, 5).map((n) => `
                <div class="notice-item${n.readAt ? '' : ' unread'}">
                  <div><h4>${esc(n.title)}</h4><p>${esc(n.body || '')}</p></div>
                  <time>${fmtDate(n.createdAt)}</time>
                </div>`).join('')}
            </div>
            ${account.counts?.unreadNotifications ? '<div class="form-actions"><button class="btn ghost small" type="button" data-action="read-all">Mark all as read</button></div>' : ''}
          ` : '<div class="empty-note">You are all caught up.</div>'}
        </section>

        ${account.badges?.length ? `
        <section class="panel account-panel">
          <h2>Badges</h2>
          <div class="account-actions" style="margin-top:12px">
            ${account.badges.map((b) => `<span class="badge gold" title="${esc(b.description || '')}">${esc(b.name)}</span>`).join('')}
          </div>
        </section>` : ''}
      </div>
    </div>`;
}

function tabGenerations(account) {
  return `
    <section class="panel account-panel">
      <h2>Generations</h2>
      <p class="panel-intro">Every generation tied to your account, newest first. The desktop client and studio API share this history.</p>
      ${generationRows(state.generations || account.recentGenerations || [])}
    </section>`;
}

function tabApiKeys(account) {
  const keys = account.apiKeys || [];
  return `
    <section class="panel account-panel">
      <h2>API keys</h2>
      <p class="panel-intro">Create personal keys for the PixelForge API and scripts. Keys are shown once and stored as a hash.</p>
      <form id="key-form" class="inline-form">
        <label class="field"><span>Key name</span><input type="text" name="name" maxlength="80" placeholder="e.g. CI pipeline" required></label>
        <button type="submit" class="btn primary">Create API key</button>
      </form>
      ${state.keyReveal ? `
        <div class="key-reveal" role="status">
          <p>Copy this key now. It will not be shown again.</p>
          <code id="key-reveal-value">${esc(state.keyReveal)}</code>
          <button type="button" class="btn ghost small" data-action="copy-key">Copy key</button>
        </div>` : ''}
      <div class="section-gap">
        ${keys.length ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Created</th><th>Last used</th><th>Status</th><th></th></tr></thead>
              <tbody>
                ${keys.map((k) => `
                  <tr>
                    <td>${esc(k.name)}</td>
                    <td><span class="mono">${esc(k.prefix)}…</span></td>
                    <td class="nowrap">${esc((k.scopes || []).join(', '))}</td>
                    <td class="nowrap">${fmtDate(k.createdAt)}</td>
                    <td class="nowrap">${fmtDateTime(k.lastUsedAt)}</td>
                    <td>${statusBadge(k.revokedAt ? 'revoked' : 'active')}</td>
                    <td>${k.revokedAt ? '' : `<button type="button" class="btn ghost small" data-action="revoke-key" data-id="${Number(k.id)}">Revoke</button>`}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<div class="empty-note">No API keys yet.</div>'}
      </div>
    </section>`;
}

function tabAi(account) {
  const creds = account.aiCredentials || [];
  return `
    <section class="panel account-panel">
      <h2>AI providers</h2>
      <p class="panel-intro">Connect your own model provider for the PixelForge desktop client. Keys are encrypted at rest and only a short hint is shown after saving.</p>
      <form id="cred-form" class="form-grid">
        <label class="field"><span>Provider</span>
          <select name="providerSlug">
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="openrouter">OpenRouter</option>
            <option value="ollama">Ollama</option>
          </select>
        </label>
        <label class="field"><span>Label</span><input type="text" name="label" maxlength="80" placeholder="e.g. Work key"></label>
        <label class="field full"><span>API key</span><input type="password" name="apiKey" autocomplete="off" maxlength="300" placeholder="Paste provider API key" required></label>
        <label class="field"><span>Base URL override <span class="faint">(optional)</span></span><input type="text" name="baseUrlOverride" maxlength="300" placeholder="https://api.openai.com/v1"></label>
        <label class="field"><span>Default model <span class="faint">(optional)</span></span><input type="text" name="defaultModel" maxlength="120" placeholder="gpt-4.1-mini"></label>
        <div class="full form-actions" style="margin-top:2px"><button type="submit" class="btn primary">Save provider key</button></div>
      </form>
      <div class="section-gap">
        ${creds.length ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Provider</th><th>Label</th><th>Key hint</th><th>Default model</th><th>Added</th><th></th></tr></thead>
              <tbody>
                ${creds.map((c) => `
                  <tr>
                    <td><span class="badge cyan">${esc(c.providerName || c.provider)}</span></td>
                    <td>${esc(c.label)}</td>
                    <td><span class="mono">${esc(c.keyHint || '••••')}</span></td>
                    <td class="nowrap">${esc(c.defaultModel || '-')}</td>
                    <td class="nowrap">${fmtDate(c.createdAt)}</td>
                    <td><button type="button" class="btn ghost small" data-action="delete-cred" data-id="${Number(c.id)}">Remove</button></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<div class="empty-note">No provider keys connected yet. The desktop client also lets you configure keys on each PC.</div>'}
      </div>
    </section>`;
}

function tabPreferences(account) {
  const p = account.preferences || {};
  const sizes = [64, 96, 128, 192, 256, 384, 512];
  const styles = [['rpg', '16-bit RPG'], ['gameboy', 'Game Boy'], ['pico8', 'PICO-8'], ['nes', 'NES'], ['dark', 'Dark fantasy']];
  return `
    <section class="panel account-panel">
      <h2>Studio preferences</h2>
      <p class="panel-intro">Defaults applied when you open a tool in the studio.</p>
      <form id="prefs-form" class="form-grid">
        <label class="field"><span>Default provider</span>
          <select name="defaultProvider">
            <option value="local" ${(p.default_provider || 'local') === 'local' ? 'selected' : ''}>PixelForge Engine</option>
            <option value="pixellab" ${p.default_provider === 'pixellab' ? 'selected' : ''}>PixelLab Cloud</option>
          </select>
        </label>
        <label class="field"><span>Character sprite size</span>
          <select name="defaultCharacterSize">${sizes.map((s) => `<option value="${s}" ${Number(p.default_character_size) === s ? 'selected' : ''}>${s} × ${s}</option>`).join('')}</select>
        </label>
        <label class="field"><span>Background width</span><input type="number" name="defaultBackgroundWidth" min="16" max="512" step="4" value="${Number(p.default_background_width || 256)}"></label>
        <label class="field"><span>Background height</span><input type="number" name="defaultBackgroundHeight" min="16" max="512" step="4" value="${Number(p.default_background_height || 144)}"></label>
        <label class="field"><span>Steps</span><input type="number" name="defaultSteps" min="1" max="60" step="1" value="${Number(p.default_steps || 20)}"></label>
        <label class="field"><span>Guidance</span><input type="number" name="defaultGuidance" min="1" max="20" step="0.1" value="${Number(p.default_guidance || 6.5)}"></label>
        <label class="field"><span>Style preset</span>
          <select name="defaultStylePreset">${styles.map(([value, label]) => `<option value="${value}" ${(p.default_style_preset || 'rpg') === value ? 'selected' : ''}>${label}</option>`).join('')}</select>
        </label>
        <label class="field"><span>Language</span>
          <select name="language"><option value="en" ${(p.language || 'en') === 'en' ? 'selected' : ''}>English</option><option value="vi" ${p.language === 'vi' ? 'selected' : ''}>Tiếng Việt</option></select>
        </label>
        <div class="full stack" style="gap:8px">
          <label class="check"><input type="checkbox" name="emailNotifications" ${p.email_notifications === false ? '' : 'checked'}><span>Email me about account and generation events</span></label>
          <label class="check"><input type="checkbox" name="marketingOptIn" ${p.marketing_opt_in ? 'checked' : ''}><span>Send occasional product news and tips</span></label>
        </div>
        <div class="full form-actions"><button type="submit" class="btn primary">Save preferences</button><span class="form-message hidden" id="prefs-message" role="status"></span></div>
      </form>
    </section>`;
}

function tabProfile(account) {
  const u = account.user;
  return `
    <div class="two-col">
      <section class="panel account-panel">
        <h2>Profile</h2>
        <p class="panel-intro">How you appear across PixelForge.</p>
        <form id="profile-form" class="form-grid">
          <label class="field"><span>Display name</span><input type="text" name="displayName" maxlength="80" value="${esc(u.displayName || '')}"></label>
          <label class="field"><span>Username</span><input type="text" name="username" maxlength="24" pattern="[a-z0-9_]{3,24}" value="${esc(u.username || '')}"></label>
          <label class="field"><span>Country</span><input type="text" name="country" maxlength="60" value="${esc(u.country || '')}"></label>
          <label class="field"><span>Timezone</span><input type="text" name="timezone" maxlength="60" placeholder="Asia/Ho_Chi_Minh" value="${esc(u.timezone || '')}"></label>
          <label class="field"><span>Website</span><input type="text" name="website" maxlength="200" placeholder="https://" value="${esc(u.website || '')}"></label>
          <label class="field"><span>Favorite style</span><input type="text" name="favoriteStyle" maxlength="80" placeholder="16-bit RPG" value="${esc(u.favoriteStyle || '')}"></label>
          <label class="field full"><span>Company / studio</span><input type="text" name="company" maxlength="100" value="${esc(u.company || '')}"></label>
          <label class="field full"><span>Bio</span><textarea name="bio" maxlength="500" rows="3" placeholder="Tell the community what you make.">${esc(u.bio || '')}</textarea></label>
          <div class="full form-actions"><button type="submit" class="btn primary">Save profile</button><span class="form-message hidden" id="profile-message" role="status"></span></div>
        </form>
      </section>

      <div class="stack">
        <section class="panel account-panel">
          <h2>Account</h2>
          <div class="stack" style="gap:8px;margin-top:12px">
            <p class="muted" style="font-size:var(--text-sm)">Email: <strong style="color:var(--text)">${esc(u.email)}</strong></p>
            <p class="muted" style="font-size:var(--text-sm)">Member since: <strong style="color:var(--text)">${fmtDate(u.createdAt)}</strong></p>
            <p><span class="muted" style="font-size:var(--text-sm)">Role:</span> ${roleBadge(u.role)}</p>
          </div>
        </section>
        <section class="panel account-panel">
          <h2>Change password</h2>
          <p class="panel-intro">Use at least 8 characters with letters and numbers.</p>
          <form id="password-form" class="stack" style="gap:12px">
            <label class="field"><span>Current password</span><input type="password" name="currentPassword" autocomplete="current-password" required></label>
            <label class="field"><span>New password</span><input type="password" name="newPassword" autocomplete="new-password" minlength="8" required></label>
            <label class="field"><span>Confirm new password</span><input type="password" name="confirmPassword" autocomplete="new-password" minlength="8" required></label>
            <div class="form-actions"><button type="submit" class="btn primary">Update password</button><span class="form-message hidden" id="password-message" role="status"></span></div>
          </form>
        </section>
      </div>
    </div>`;
}

function renderPanel() {
  const account = state.account;
  const panel = root.querySelector('#account-tab-panel');
  if (!panel) return;
  if (state.tab === 'generations') panel.innerHTML = tabGenerations(account);
  else if (state.tab === 'apikeys') panel.innerHTML = tabApiKeys(account);
  else if (state.tab === 'ai') panel.innerHTML = tabAi(account);
  else if (state.tab === 'preferences') panel.innerHTML = tabPreferences(account);
  else if (state.tab === 'profile') panel.innerHTML = tabProfile(account);
  else panel.innerHTML = tabOverview(account);
  bindPanel();
}

function setMessage(id, text, type = 'success') {
  const node = root.querySelector(`#${id}`);
  if (!node) return;
  node.textContent = text;
  node.className = `form-message ${type}`;
}

async function refreshAccount() {
  try {
    const me = await api('/api/auth/me');
    if (!me.user) {
      state.user = null;
      state.account = null;
      renderAuth();
      return;
    }
    state.user = me.user;
    state.account = me.account;
    renderAccount();
  } catch (error) {
    state.authError = error.message;
    renderAuth();
  }
}

function renderAccount() {
  const account = state.account;
  if (!account) return renderAuth();
  const user = account.user || state.user;
  root.innerHTML = `
    <section class="panel account-header">
      <div class="account-identity">
        <span class="avatar-initials" aria-hidden="true">${esc(initials(user))}</span>
        <div>
          <h1>${esc(user.displayName || user.username || 'PixelForge artist')}</h1>
          <p>${esc(user.email)} · @${esc(user.username || 'artist')}</p>
          <div class="account-actions" style="margin-top:8px">${roleBadge(user.role)} <span class="badge gold">${esc(account.plan?.name || 'Starter')}</span>${account.counts?.unreadNotifications ? `<span class="badge cyan">${account.counts.unreadNotifications} new</span>` : ''}</div>
        </div>
      </div>
      <div class="account-actions">
        ${user.role === 'admin' ? '<a class="btn primary small" href="admin.html">Open admin</a>' : ''}
        <a class="btn ghost small" href="sync.html">Device sync</a>
        <a class="btn ghost small" href="character.html">Create a character</a>
        <button type="button" class="btn ghost small" data-action="signout">Sign out</button>
      </div>
    </section>

    ${statCards(account)}

    <nav class="tabs" role="tablist" aria-label="Account sections">
      ${TABS.map(([id, label]) => `<button type="button" role="tab" aria-selected="${state.tab === id}" class="tab-btn${state.tab === id ? ' active' : ''}" data-tab="${id}">${label}</button>`).join('')}
    </nav>

    <div id="account-tab-panel"></div>`;

  root.querySelectorAll('[data-action="signout"]').forEach((button) => button.addEventListener('click', signOut));
  renderPanel();
}

async function signOut() {
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
  state.user = null;
  state.account = null;
  state.keyReveal = null;
  state.generations = null;
  state.authMode = 'login';
  state.authError = '';
  state.authNotice = 'You have been signed out.';
  renderAuth();
}

async function switchTab(tab) {
  state.tab = tab;
  if (tab === 'generations' && !state.generations) {
    try {
      const result = await api('/api/account/generations?limit=100');
      state.generations = result.generations || [];
    } catch {
      state.generations = state.account?.recentGenerations || [];
    }
  }
  root.querySelectorAll('.tab-btn').forEach((button) => {
    const active = button.dataset.tab === state.tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  renderPanel();
}

function bindPanel() {
  root.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => switchTab(button.dataset.tab));
  });
  root.querySelectorAll('[data-action="revoke-key"]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('Revoke this API key? Applications using it will stop working.')) return;
      try {
        await api(`/api/account/api-keys/${button.dataset.id}`, { method: 'DELETE' });
        await refreshAccount();
      } catch (error) { window.alert(error.message); }
    });
  });
  root.querySelectorAll('[data-action="delete-cred"]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('Remove this AI provider credential?')) return;
      try {
        await api(`/api/account/ai-credentials/${button.dataset.id}`, { method: 'DELETE' });
        await refreshAccount();
      } catch (error) { window.alert(error.message); }
    });
  });
  root.querySelectorAll('[data-action="copy-key"]').forEach((button) => {
    button.addEventListener('click', async () => {
      const value = root.querySelector('#key-reveal-value')?.textContent || '';
      try { await navigator.clipboard.writeText(value); button.textContent = 'Copied'; } catch { button.textContent = 'Select and copy'; }
    });
  });
  root.querySelectorAll('[data-action="read-all"]').forEach((button) => {
    button.addEventListener('click', async () => {
      try { await api('/api/account/notifications/read-all', { method: 'POST', body: {} }); await refreshAccount(); } catch (error) { window.alert(error.message); }
    });
  });

  const keyForm = root.querySelector('#key-form');
  if (keyForm) {
    keyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = new FormData(keyForm).get('name');
      try {
        const result = await api('/api/account/api-keys', { method: 'POST', body: { name } });
        state.keyReveal = result.key;
        await refreshAccount();
      } catch (error) { window.alert(error.message); }
    });
  }

  const credForm = root.querySelector('#cred-form');
  if (credForm) {
    credForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(credForm).entries());
      try {
        await api('/api/account/ai-credentials', { method: 'POST', body: data });
        await refreshAccount();
      } catch (error) { window.alert(error.message); }
    });
  }

  const prefsForm = root.querySelector('#prefs-form');
  if (prefsForm) {
    prefsForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = new FormData(prefsForm);
      try {
        await api('/api/account/preferences', {
          method: 'PATCH',
          body: {
            defaultProvider: form.get('defaultProvider'),
            defaultCharacterSize: Number(form.get('defaultCharacterSize')),
            defaultBackgroundWidth: Number(form.get('defaultBackgroundWidth')),
            defaultBackgroundHeight: Number(form.get('defaultBackgroundHeight')),
            defaultSteps: Number(form.get('defaultSteps')),
            defaultGuidance: Number(form.get('defaultGuidance')),
            defaultStylePreset: form.get('defaultStylePreset'),
            language: form.get('language'),
            emailNotifications: form.get('emailNotifications') === 'on',
            marketingOptIn: form.get('marketingOptIn') === 'on',
          },
        });
        setMessage('prefs-message', 'Preferences saved.', 'success');
        await refreshAccount();
        setMessage('prefs-message', 'Preferences saved.', 'success');
      } catch (error) { setMessage('prefs-message', error.message, 'error'); }
    });
  }

  const profileForm = root.querySelector('#profile-form');
  if (profileForm) {
    profileForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(profileForm).entries());
      try {
        await api('/api/account/profile', { method: 'PATCH', body: data });
        await refreshAccount();
        setMessage('profile-message', 'Profile updated.', 'success');
      } catch (error) { setMessage('profile-message', error.message, 'error'); }
    });
  }

  const passwordForm = root.querySelector('#password-form');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(passwordForm).entries());
      if (data.newPassword !== data.confirmPassword) { setMessage('password-message', 'New passwords do not match.', 'error'); return; }
      try {
        await api('/api/auth/change-password', { method: 'POST', body: { currentPassword: data.currentPassword, newPassword: data.newPassword } });
        passwordForm.reset();
        setMessage('password-message', 'Password updated.', 'success');
      } catch (error) { setMessage('password-message', error.message, 'error'); }
    });
  }
}

async function boot() {
  initSite().catch(() => undefined);
  try {
    const me = await api('/api/auth/me');
    if (me.user && me.account) {
      state.user = me.user;
      state.account = me.account;
      renderAccount();
    } else {
      state.authNotice = me.staleSession ? 'Your session expired. Please sign in again.' : '';
      renderAuth();
    }
  } catch (error) {
    state.authError = error.message || 'Could not reach the PixelForge API.';
    renderAuth();
  }
}

boot();
