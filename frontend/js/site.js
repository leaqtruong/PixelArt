import { api, apiUrl } from './api.js';
import { setState } from './state.js';
import { renderProviderStatus } from './ui.js';

const FALLBACK_PROVIDER = {
  id: 'local',
  name: 'PixelForge Engine',
  available: false,
  description: 'The studio API is not responding yet.',
};

async function syncTopbarAuth() {
  try {
    const response = await fetch(apiUrl('/api/auth/me'), { credentials: 'include' });
    if (!response.ok) return;
    const data = await response.json().catch(() => ({}));
    if (!data?.user) return;
    const signIn = document.querySelector('.topbar-signin');
    const primary = document.querySelector('.topbar-right .btn.primary');
    if (signIn) {
      signIn.textContent = 'My account';
      signIn.href = 'account.html';
    }
    if (primary) {
      primary.textContent = 'Open Studio';
      primary.href = 'studio.html';
    }
  } catch {
    // Leave the signed-out header when the API is not reachable.
  }
}

export async function initSite({ withPalettes = false, withGallery = false, withCivitai = false } = {}) {
  syncTopbarAuth();

  let models = null;
  try {
    models = await api.getModels();
  } catch {
    models = null;
  }

  if (models) {
    const providers = models.providers || [];
    renderProviderStatus(providers);
    setState({ providers, provider: models.defaultProvider || 'local' });
  } else {
    renderProviderStatus([FALLBACK_PROVIDER]);
    setState({ providers: [FALLBACK_PROVIDER], provider: 'local' });
  }

  const [palettes, gallery, civitai] = await Promise.all([
    withPalettes ? api.getPalettes().catch(() => ({ palettes: [] })) : Promise.resolve(null),
    withGallery ? api.getGallery().catch(() => ({ items: [] })) : Promise.resolve(null),
    withCivitai ? api.civitai.models().catch(() => ({ models: [] })) : Promise.resolve(null),
  ]);

  const patch = {};
  if (palettes) patch.palettes = palettes.palettes || [];
  if (gallery) patch.gallery = gallery.items || [];
  if (civitai) patch.civitaiModels = civitai.models || [];
  if (Object.keys(patch).length) setState(patch);

  return {
    models,
    palettes: palettes?.palettes || [],
    gallery: gallery?.items || [],
    civitaiModels: civitai?.models || [],
  };
}
