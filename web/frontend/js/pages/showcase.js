import { initSite } from '../site.js';
import {
  fetchContent,
  renderCharacters,
  renderItems,
  renderStyles,
  renderWorlds,
  setStats,
  showContentError,
} from '../marketing.js';

async function boot() {
  initSite();
  try {
    const content = await fetchContent();
    const showcase = content.showcase || {};
    renderCharacters(showcase.characters || [], 'character-grid');
    renderWorlds(showcase.worlds || [], 'world-grid');
    renderStyles(Array.isArray(content.styles) ? content.styles : [], 'style-grid');
    renderItems(showcase.items || [], 'item-grid');
    setStats(content);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    showContentError();
    console.error('Failed to load studio content', error);
  }
}

boot();
