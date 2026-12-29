import { initSite } from '../site.js';
import { fetchContent, renderFaqs, setStats, showContentError } from '../marketing.js';

async function boot() {
  initSite();
  try {
    const content = await fetchContent();
    renderFaqs(Array.isArray(content.faqs) ? content.faqs : [], 'faq-list');
    setStats(content);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    showContentError();
    console.error('Failed to load studio content', error);
  }
}

boot();
