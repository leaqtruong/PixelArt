import { createApp, computed, onMounted, ref } from '/vendor/vue.esm-browser.prod.js';
import { apiUrl } from '../api.js';
import { initSite } from '../site.js';

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(apiUrl(path), {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function fmtDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const App = {
  setup() {
    const loggedIn = ref(true);
    const loading = ref(true);
    const busy = ref(false);
    const error = ref('');
    const notice = ref('');
    const overview = ref(null);
    const pairing = ref(null);
    const activeConversation = ref(null);
    const activeMessages = ref([]);
    const credForm = ref({ providerSlug: 'openai', label: '', apiKey: '', defaultModel: '' });

    const devices = computed(() => overview.value?.devices || []);
    const conversations = computed(() => overview.value?.conversations || []);
    const workspaces = computed(() => overview.value?.workspaces || []);
    const credentials = computed(() => overview.value?.credentials || []);
    const credits = computed(() => overview.value?.credits?.balance ?? 0);
    const planName = computed(() => overview.value?.plan?.name || 'Starter');
    const user = computed(() => overview.value?.user || {});
    const initials = computed(() => {
      const name = user.value.displayName || user.value.username || user.value.email || 'PF';
      return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'PF';
    });

    async function load() {
      loading.value = true;
      error.value = '';
      try {
        overview.value = await api('/api/account/sync');
        loggedIn.value = true;
      } catch (err) {
        if (err.status === 401 || /sign in|unauthor|authentication/i.test(err.message)) {
          loggedIn.value = false;
          overview.value = null;
          error.value = '';
        } else {
          error.value = err.message;
        }
      } finally {
        loading.value = false;
      }
    }

    async function generateCode() {
      busy.value = true;
      error.value = '';
      notice.value = '';
      try {
        pairing.value = await api('/api/account/pairing-code', { method: 'POST', body: {} });
        notice.value = 'Pairing code created. Enter it in PixelForge Desktop → Settings → PixelForge Sync within 10 minutes.';
        await load();
      } catch (err) { error.value = err.message; } finally { busy.value = false; }
    }

    async function revokeDevice(device) {
      if (!window.confirm(`Revoke ${device.deviceName}? The desktop client will need to sign in or pair again.`)) return;
      busy.value = true;
      error.value = '';
      try {
        await api(`/api/account/devices/${device.id}`, { method: 'DELETE' });
        notice.value = `${device.deviceName} revoked.`;
        await load();
      } catch (err) { error.value = err.message; } finally { busy.value = false; }
    }

    async function openConversation(conversation) {
      if (activeConversation.value?.id === conversation.id) {
        activeConversation.value = null;
        activeMessages.value = [];
        return;
      }
      error.value = '';
      try {
        const data = await api(`/api/account/sync/conversations/${conversation.id}/messages`);
        activeConversation.value = data.conversation;
        activeMessages.value = data.messages || [];
      } catch (err) { error.value = err.message; }
    }

    async function saveCredential() {
      busy.value = true;
      error.value = '';
      notice.value = '';
      try {
        await api('/api/account/ai-credentials', { method: 'POST', body: credForm.value });
        credForm.value = { providerSlug: 'openai', label: '', apiKey: '', defaultModel: '' };
        notice.value = 'Provider key saved and encrypted. It will sync to linked desktop clients.';
        await load();
      } catch (err) { error.value = err.message; } finally { busy.value = false; }
    }

    onMounted(() => { initSite().catch(() => undefined); load(); });

    return {
      loggedIn, loading, busy, error, notice, overview, pairing, activeConversation, activeMessages, credForm,
      devices, conversations, workspaces, credentials, credits, planName, user, initials,
      load, generateCode, revokeDevice, openConversation, saveCredential, fmtDate,
    };
  },
  template: `
    <div v-if="!loggedIn" class="panel denied">
      <h1>Sign in to manage device sync</h1>
      <p>Pair the PixelForge desktop client, review linked PCs and see synced chats, provider keys and workspaces.</p>
      <a class="btn primary" href="account.html">Go to Account</a>
    </div>

    <div v-else-if="loading && !overview" class="panel denied">
      <span class="spinner" aria-hidden="true"></span>
      <p>Loading device sync…</p>
    </div>

    <template v-else>
      <section class="panel account-header">
        <div class="account-identity">
          <span class="avatar-initials" aria-hidden="true">{{ initials }}</span>
          <div>
            <h1>Device Sync</h1>
            <p>{{ user.displayName || user.username || 'PixelForge artist' }} · {{ user.email }} · {{ planName }} plan · {{ credits }} credits</p>
          </div>
        </div>
        <div class="account-actions">
          <button type="button" class="btn ghost small" :disabled="loading" @click="load">{{ loading ? 'Refreshing…' : 'Refresh' }}</button>
          <a class="btn ghost small" href="account.html">Back to account</a>
          <a class="btn primary small" href="character.html">Open studio</a>
        </div>
      </section>

      <div v-if="error" class="form-message error" role="alert">{{ error }}</div>
      <div v-if="notice" class="form-message success" role="status">{{ notice }}</div>

      <div class="stat-grid" style="grid-template-columns:repeat(5,minmax(0,1fr))">
        <div class="stat-card"><span class="stat-label">Linked devices</span><span class="stat-value">{{ devices.length }}</span><span class="stat-sub">Desktop clients</span></div>
        <div class="stat-card"><span class="stat-label">Synced chats</span><span class="stat-value">{{ conversations.length }}</span><span class="stat-sub">Conversations</span></div>
        <div class="stat-card"><span class="stat-label">Provider keys</span><span class="stat-value">{{ credentials.length }}</span><span class="stat-sub">Encrypted</span></div>
        <div class="stat-card"><span class="stat-label">Workspaces</span><span class="stat-value">{{ workspaces.length }}</span><span class="stat-sub">Shared folders</span></div>
        <div class="stat-card"><span class="stat-label">Credits</span><span class="stat-value">{{ credits }}</span><span class="stat-sub">{{ planName }}</span></div>
      </div>

      <div class="two-col">
        <section class="panel account-panel">
          <h2>Pair a desktop client</h2>
          <p class="panel-intro">Generate a one-time code, then open PixelForge Desktop → Settings → PixelForge Sync and enter it. The desktop client can also sign in with the same email and password.</p>
          <div class="account-actions">
            <button type="button" class="btn primary" :disabled="busy" @click="generateCode">{{ busy ? 'Working…' : 'Generate pairing code' }}</button>
            <span v-if="overview?.syncedAt" class="faint" style="font-size:var(--text-xs)">Last refreshed {{ fmtDate(overview.syncedAt) }}</span>
          </div>
          <div v-if="pairing" class="pair-code" role="status">
            <span class="pair-label">One-time pairing code</span>
            <strong>{{ pairing.code }}</strong>
            <span class="faint">Expires {{ fmtDate(pairing.expiresAt) }} · single use</span>
          </div>
        </section>

        <section class="panel account-panel">
          <h2>Synced provider keys</h2>
          <p class="panel-intro">Keys saved here are encrypted at rest and delivered to linked desktop clients on sync, so you only configure each provider once.</p>
          <form class="form-grid" @submit.prevent="saveCredential">
            <label class="field"><span>Provider</span>
              <select v-model="credForm.providerSlug">
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="openrouter">OpenRouter</option>
                <option value="ollama">Ollama</option>
              </select>
            </label>
            <label class="field"><span>Label</span><input type="text" v-model="credForm.label" maxlength="80" placeholder="Work key"></label>
            <label class="field full"><span>API key</span><input type="password" v-model="credForm.apiKey" maxlength="300" placeholder="Paste provider API key" autocomplete="off"></label>
            <label class="field full"><span>Default model <span class="faint">(optional)</span></span><input type="text" v-model="credForm.defaultModel" maxlength="120" placeholder="gpt-4.1-mini"></label>
            <div class="full form-actions" style="margin-top:2px"><button type="submit" class="btn primary" :disabled="busy || credForm.apiKey.length < 8">Save and sync key</button></div>
          </form>
          <div class="section-gap">
            <div v-if="!credentials.length" class="empty-note">No provider keys yet. Add one above or from the Account page.</div>
            <div v-else class="table-scroll">
              <table class="data-table">
                <thead><tr><th>Provider</th><th>Label</th><th>Key hint</th><th>Default model</th><th>Added</th></tr></thead>
                <tbody>
                  <tr v-for="c in credentials" :key="c.id">
                    <td><span class="badge cyan">{{ c.providerName || c.provider }}</span></td>
                    <td>{{ c.label }}</td>
                    <td><span class="mono">{{ c.keyHint }}</span></td>
                    <td>{{ c.defaultModel || '-' }}</td>
                    <td class="nowrap">{{ fmtDate(c.createdAt) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>

      <section class="panel account-panel">
        <h2>Linked devices</h2>
        <p class="panel-intro">Each paired or signed-in desktop client gets its own revocable API token. Last seen updates whenever the app syncs.</p>
        <div v-if="!devices.length" class="empty-note">No desktop clients linked yet. Generate a pairing code above, then enter it in the app.</div>
        <div v-else class="device-grid">
          <article v-for="d in devices" :key="d.id" class="device-card">
            <div class="device-head">
              <div>
                <h3>{{ d.deviceName }}</h3>
                <p class="faint">{{ d.platform }} · {{ d.keyPrefix ? 'key ' + d.keyPrefix + '…' : 'no key' }}</p>
              </div>
              <span class="badge" :class="d.revokedAt ? 'danger' : (d.lastSeenAt ? 'ok' : '')">{{ d.revokedAt ? 'revoked' : (d.lastSeenAt ? 'linked' : 'pending') }}</span>
            </div>
            <dl class="device-meta">
              <div><dt>Last sync</dt><dd>{{ fmtDate(d.lastSeenAt) }}</dd></div>
              <div><dt>Linked</dt><dd>{{ fmtDate(d.createdAt) }}</dd></div>
              <div><dt>Client</dt><dd>{{ d.syncState?.client || 'PixelForge Desktop' }}</dd></div>
            </dl>
            <div class="form-actions" style="margin-top:10px">
              <button type="button" class="btn ghost small" :disabled="busy" @click="revokeDevice(d)">{{ d.revokedAt ? 'Remove' : 'Revoke access' }}</button>
            </div>
          </article>
        </div>
      </section>

      <div class="two-col">
        <section class="panel account-panel">
          <h2>Synced chats</h2>
          <p class="panel-intro">Conversations shared between the web account and the desktop client.</p>
          <div v-if="!conversations.length" class="empty-note">No synced chats yet. When PixelForge Desktop pushes a conversation it will appear here.</div>
          <div v-else class="stack" style="gap:8px">
            <article v-for="c in conversations" :key="c.id" class="notice-item">
              <div style="flex:1;min-width:0">
                <h4>{{ c.title }}</h4>
                <p>{{ c.messageCount }} messages<span v-if="c.lastMessage"> · {{ c.lastMessage.role }}: {{ c.lastMessage.preview }}</span></p>
                <p class="faint" style="font-size:var(--text-xs);margin-top:4px">Updated {{ fmtDate(c.updatedAt) }}</p>
                <div v-if="activeConversation && activeConversation.id === c.id" class="conversation-messages">
                  <div v-for="m in activeMessages" :key="m.id" class="chat-message" :class="m.role">
                    <span class="badge" :class="m.role === 'assistant' ? 'cyan' : m.role === 'user' ? 'gold' : ''">{{ m.role }}</span>
                    <p>{{ m.content }}</p>
                  </div>
                  <p v-if="!activeMessages.length" class="faint">No messages in this conversation.</p>
                </div>
              </div>
              <button type="button" class="btn ghost small" @click="openConversation(c)">{{ activeConversation && activeConversation.id === c.id ? 'Hide' : 'View' }}</button>
            </article>
          </div>
        </section>

        <section class="panel account-panel">
          <h2>Synced workspaces</h2>
          <p class="panel-intro">Project folders linked from the desktop client.</p>
          <div v-if="!workspaces.length" class="empty-note">No workspaces synced yet.</div>
          <div v-else class="notice-list">
            <div v-for="w in workspaces" :key="w.id" class="notice-item">
              <div><h4>{{ w.name }}</h4><p class="mono">{{ w.path || 'No path recorded' }}</p></div>
              <time>{{ w.trustedAt ? 'trusted' : 'untrusted' }}</time>
            </div>
          </div>
        </section>
      </div>
    </template>`,
};

createApp(App).mount('#sync-app');
