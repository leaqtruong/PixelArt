const API_BASE = String(window.PIXELFORGE_API_BASE || '').replace(/\/+$/, '');

export function apiUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function assetUrl(url) {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return apiUrl(url);
}

async function request(url, options = {}) {
  let response;
  try {
    response = await fetch(apiUrl(url), options);
  } catch (error) {
    throw new Error(`Could not reach the studio API: ${error.message}`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

function json(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export const api = {
  getModels: () => request('/api/models'),
  getPalettes: () => request('/api/palettes'),
  getGallery: () => request('/api/gallery'),
  getJob: (id) => request(`/api/jobs/${encodeURIComponent(id)}`),
  generate: (payload) => request('/api/generate', json('POST', payload)),
  convert: (payload) => request('/api/convert', json('POST', payload)),
  deleteGallery: (id) => request(`/api/gallery/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  tools: {
    character: (payload) => request('/api/tools/character', json('POST', payload)),
    animate: (payload) => request('/api/tools/animate', json('POST', payload)),
    tileset: (payload) => request('/api/tools/tileset', json('POST', payload)),
    edit: (payload) => request('/api/tools/edit', json('POST', payload)),
    utility: (payload) => request('/api/tools/utility', json('POST', payload)),
  },
  civitai: {
    search(params = {}) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== '' && value !== null && value !== undefined) query.set(key, String(value));
      }
      return request(`/api/civitai/search?${query.toString()}`);
    },
    models: () => request('/api/civitai/models'),
    install: (payload) => request('/api/civitai/install', json('POST', payload)),
    remove: (id) => request(`/api/civitai/models/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
};
