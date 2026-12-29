import { initSite } from '../site.js';
import { fetchContent, renderPlans, setStats, setText, showContentError } from '../marketing.js';

async function boot() {
  initSite();
  try {
    const content = await fetchContent();
    const settings = content.settings || {};
    setText('pricing-intro', settings['home.pricing_intro']);
    setText('pricing-note', settings['home.pricing_note']);
    renderPlans(Array.isArray(content.plans) ? content.plans : [], 'plan-grid');
    setStats(content);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    showContentError();
    console.error('Failed to load studio content', error);
  }
}

boot();
