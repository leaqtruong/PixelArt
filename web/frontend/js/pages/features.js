import { initSite } from '../site.js';
import { fetchContent, setStats, showContentError } from '../marketing.js';

async function boot() {
  initSite();
  try {
    const content = await fetchContent();
    setStats(content);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    showContentError();
    console.error('Failed to load studio content', error);
  }
}

boot();
