import { AppError } from './errors.js';

export async function fetchJson(url, options = {}, { timeoutMs = 30000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { response, json, text };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AppError(504, 'The provider timed out.', 'provider_timeout');
    }
    throw new AppError(502, `Could not reach ${new URL(url).host}.`, 'provider_unreachable', {
      cause: error.message,
    });
  } finally {
    clearTimeout(timer);
  }
}
