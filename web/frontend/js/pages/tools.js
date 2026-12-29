import { initSite } from '../site.js';
import { fetchContent, renderTools, setStats, showContentError } from '../marketing.js';

async function boot() {
  initSite();
  try {
    const content = await fetchContent();
    const tools = Array.isArray(content.tools) ? content.tools : [];
    renderTools(tools, 'tool-grid');
    setStats(content);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    showContentError();
    console.error('Failed to load studio content', error);
  }
}

boot();
