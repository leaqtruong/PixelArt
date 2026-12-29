import { initSite } from '../site.js';
import { fetchContent, renderDock, setStats, setText, showContentError } from '../marketing.js';

async function boot() {
  initSite();
  try {
    const content = await fetchContent();
    const settings = content.settings || {};
    setText('hero-title', settings['home.hero_title']);
    setText('hero-accent', settings['home.hero_accent']);
    setText('hero-subtitle', settings['home.hero_subtitle']);
    setText('hero-note', settings['home.hero_note']);
    const tools = Array.isArray(content.tools) ? content.tools : [];
    renderDock(tools, 'feature-dock');
    setStats(content);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    showContentError();
    console.error('Failed to load studio content', error);
  }
}

boot();
