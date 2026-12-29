import { config } from '../../config.js';
import { AppError } from '../../utils/errors.js';

const USER_AGENT = 'PixelForge/1.0 (pixel art studio)';
const SDXL_BASE_RE = /(sdxl|stable diffusion xl|pony|illustrious|noobai|playground)/i;
const TYPES = new Map([
  ['checkpoint', 'checkpoint'],
  ['lora', 'lora'],
]);

function civitaiHeaders(extra = {}) {
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json', ...extra };
  if (config.civitai.token) headers.Authorization = `Bearer ${config.civitai.token}`;
  return headers;
}

export function stripHtml(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSdxlBaseModel(baseModel) {
  return typeof baseModel === 'string' && SDXL_BASE_RE.test(baseModel);
}

export function normalizeCivitaiType(value) {
  return TYPES.get(String(value || '').toLowerCase()) || null;
}

async function civitaiJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.civitai.timeoutMs);
  let response;
  try {
    response = await fetch(url, { headers: civitaiHeaders(), signal: controller.signal });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AppError(504, 'Civitai request timed out.', 'civitai_timeout');
    }
    throw new AppError(502, `Could not reach Civitai: ${error.message}`, 'civitai_unreachable');
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    const detail = json?.error?.message || json?.message || text.slice(0, 200);
    throw new AppError(
      response.status === 404 ? 404 : 502,
      `Civitai error (${response.status})${detail ? `: ${detail}` : ''}`,
      'civitai_error',
    );
  }
  return json;
}

export function parseCivitaiUrl(value) {
  const text = String(value || '').trim();
  if (!/civitai\.com/i.test(text)) return null;
  const modelMatch = text.match(/civitai\.com\/models\/(\d+)/i);
  if (!modelMatch) return null;
  const versionMatch = text.match(/modelVersionId=(\d+)/i) || text.match(/\/versions?\/(\d+)/i);
  return {
    modelId: Number(modelMatch[1]),
    versionId: versionMatch ? Number(versionMatch[1]) : null,
  };
}

function pickPreview(version, model) {
  const images = [
    ...(Array.isArray(version?.images) ? version.images : []),
    ...(Array.isArray(model?.images) ? model.images : []),
  ];
  const safe = images.find((image) => typeof image?.url === 'string' && (image.nsfwLevel ?? 0) <= 2);
  if (safe) return safe.url;
  const anyImage = images.find((image) => typeof image?.url === 'string');
  return anyImage ? anyImage.url : null;
}

function normalizeFile(file) {
  if (!file || typeof file !== 'object') return null;
  if (!/\.safetensors$/i.test(String(file.name || ''))) return null;
  if (file.type && String(file.type).toLowerCase() !== 'model') return null;
  if (!file.downloadUrl) return null;
  return {
    id: file.id ?? null,
    name: String(file.name),
    sizeKB: Number(file.sizeKB) || 0,
    primary: Boolean(file.primary),
    downloadUrl: String(file.downloadUrl),
  };
}

function normalizeVersion(version, type, model) {
  if (!version || !isSdxlBaseModel(version.baseModel)) return null;
  const files = (Array.isArray(version.files) ? version.files : [])
    .map(normalizeFile)
    .filter(Boolean);
  if (!files.length) return null;
  const file = files.find((entry) => entry.primary) || files[0];
  const trainedWords = Array.isArray(version.trainedWords)
    ? version.trainedWords.map((word) => String(word).trim()).filter(Boolean)
    : [];
  const description = stripHtml(version.description || model?.description || '').slice(0, 400);
  return {
    id: version.id,
    name: version.name || 'v1',
    type,
    baseModel: version.baseModel,
    trainedWords,
    file,
    files,
    previewUrl: pickPreview(version, model),
    description,
    publishedAt: version.publishedAt || version.createdAt || null,
  };
}

export function normalizeModel(model) {
  if (!model || typeof model !== 'object') return null;
  if (model.nsfw === true || model.minor === true) return null;
  const type = normalizeCivitaiType(model.type);
  if (!type) return null;
  const versions = (Array.isArray(model.modelVersions) ? model.modelVersions : [])
    .map((version) => normalizeVersion(version, type, model))
    .filter(Boolean);
  if (!versions.length) return null;
  return {
    id: model.id,
    name: model.name || `Model ${model.id}`,
    type,
    creator: model.creator?.username || null,
    tags: (Array.isArray(model.tags) ? model.tags : []).slice(0, 6),
    stats: {
      downloads: Number(model.stats?.downloadCount) || 0,
      thumbsUp: Number(model.stats?.thumbsUpCount) || 0,
    },
    description: stripHtml(model.description || '').slice(0, 300),
    versions,
  };
}

export async function getCivitaiModel(modelId) {
  return civitaiJson(`${config.civitai.baseUrl}/models/${encodeURIComponent(modelId)}`);
}

export async function getCivitaiVersion(versionId) {
  return civitaiJson(`${config.civitai.baseUrl}/model-versions/${encodeURIComponent(versionId)}`);
}

export async function searchCivitai({ query = '', type = 'lora', sort = 'Highest Rated', limit = 12, cursor = null } = {}) {
  const text = String(query || '').trim();
  const parsed = parseCivitaiUrl(text);
  if (parsed) {
    const raw = await getCivitaiModel(parsed.modelId);
    const model = normalizeModel(raw);
    if (!model) {
      throw new AppError(400, 'That Civitai model is not an SDXL-compatible checkpoint or LoRA.', 'civitai_incompatible');
    }
    if (parsed.versionId) {
      const filtered = model.versions.filter((version) => version.id === parsed.versionId);
      if (!filtered.length) {
        throw new AppError(400, 'That Civitai version is not SDXL-compatible or has no safetensors file.', 'civitai_incompatible');
      }
      model.versions = filtered;
    }
    return { items: [model], nextCursor: null };
  }

  const params = new URLSearchParams();
  params.set('limit', String(Math.min(24, Math.max(1, Number(limit) || 12))));
  if (text) params.set('query', text);
  params.set('types', type === 'checkpoint' ? 'Checkpoint' : 'LORA');
  if (sort) params.set('sort', sort);
  if (cursor) params.set('cursor', String(cursor));

  const json = await civitaiJson(`${config.civitai.baseUrl}/models?${params.toString()}`);
  const items = (Array.isArray(json?.items) ? json.items : [])
    .map(normalizeModel)
    .filter(Boolean);
  return {
    items,
    nextCursor: json?.metadata?.nextCursor || null,
  };
}
