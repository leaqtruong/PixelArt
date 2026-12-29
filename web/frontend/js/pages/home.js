import { apiUrl } from '../api.js';
import { initSite } from '../site.js';

const byId = (id) => document.getElementById(id);

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = String(text);
  return element;
}

function setText(id, value) {
  const element = byId(id);
  if (element && value !== undefined && value !== null) element.textContent = String(value);
}

function formatPrice(cents, currency) {
  const amount = (Number(cents) || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `$${amount % 1 === 0 ? amount : amount.toFixed(2)}`;
  }
}

function swatches(colors) {
  const wrap = node('span', 'lp-swatches');
  wrap.setAttribute('aria-hidden', 'true');
  (Array.isArray(colors) ? colors : []).slice(0, 6).forEach((color) => {
    const dot = node('i');
    dot.style.background = String(color);
    wrap.append(dot);
  });
  return wrap;
}

function renderPlans(plans) {
  const grid = byId('plan-grid');
  if (!grid) return;
  grid.replaceChildren();
  plans.forEach((plan) => {
    const featured = plan.code === 'pro';
    const card = node('article', `lp-plan${featured ? ' is-featured' : ''}`);
    if (featured) card.append(node('span', 'lp-plan-badge', 'Most popular'));
    card.append(node('span', 'lp-plan-name', plan.name));

    const price = node('div', 'lp-plan-price');
    price.append(node('strong', '', formatPrice(plan.priceCents, plan.currency)));
    price.append(node('span', '', plan.code === 'free' || !plan.priceCents ? 'forever' : `per ${plan.interval || 'month'}`));
    card.append(price);

    card.append(node('p', 'lp-plan-desc', plan.description));
    const list = node('ul', 'lp-plan-list');
    (plan.features || []).forEach((feature) => list.append(node('li', '', feature)));
    card.append(list);

    const cta = node('a', `btn ${featured ? 'primary' : 'ghost'}`, 'Start free');
    cta.href = 'account.html?mode=register';
    card.append(cta);
    grid.append(card);
  });
}

function renderDock(tools) {
  const dock = byId('feature-dock');
  if (!dock) return;
  dock.replaceChildren();
  tools.filter((tool) => tool.dockFeatured && tool.dockImage).forEach((tool) => {
    const item = node('a', 'lp-dock-item');
    item.href = tool.file;
    const thumb = node('span', `lp-dock-thumb${tool.dockImage.includes('/icons/') ? ' is-icon' : ''}`);
    const image = node('img');
    image.src = tool.dockImage;
    image.alt = '';
    image.width = 40;
    image.height = 40;
    image.decoding = 'async';
    thumb.append(image);
    const text = node('span', 'lp-dock-text');
    text.append(node('span', 'lp-dock-name', tool.dockName));
    text.append(node('span', 'lp-dock-sub', tool.dockSub));
    item.append(thumb, text);
    dock.append(item);
  });
}

function renderCharacters(items) {
  const grid = byId('character-grid');
  if (!grid) return;
  grid.replaceChildren();
  items.forEach((item) => {
    const tile = node('div', 'lp-char');
    const image = node('img');
    image.src = item.imageUrl;
    image.alt = `${item.title} pixel art sprite`;
    image.width = 128;
    image.height = 128;
    image.decoding = 'async';
    tile.append(image, node('span', 'lp-char-name', item.title));
    grid.append(tile);
  });
}

function renderWorlds(items) {
  const grid = byId('world-grid');
  if (!grid) return;
  grid.replaceChildren();
  items.forEach((item, index) => {
    const figure = node('figure', `lp-world${index === 0 ? ' is-featured' : ''}`);
    const image = node('img');
    image.src = item.imageUrl;
    image.alt = `${item.title} pixel art background`;
    image.width = 256;
    image.height = 144;
    image.decoding = 'async';
    figure.append(image, node('figcaption', 'lp-world-name', item.title));
    grid.append(figure);
  });
}

function renderStyles(styles) {
  const grid = byId('style-grid');
  if (!grid) return;
  grid.replaceChildren();
  styles.forEach((style) => {
    const card = node('a', 'lp-style-card');
    card.href = `character.html?style=${encodeURIComponent(style.slug)}`;

    const art = node('span', 'lp-style-art');
    const image = node('img');
    image.src = style.previewUrl;
    image.alt = `${style.name} pixel art style sample`;
    image.width = 128;
    image.height = 128;
    image.decoding = 'async';
    art.append(image);

    const meta = node('span', 'lp-style-meta');
    const text = node('span', 'lp-style-text');
    text.append(node('span', 'lp-style-name', style.name), node('span', 'lp-style-cta', 'Use style'));
    meta.append(text);
    if (style.colors && style.colors.length) meta.append(swatches(style.colors));
    card.append(art, meta);
    grid.append(card);
  });
}

function renderItems(items) {
  const grid = byId('item-grid');
  if (!grid) return;
  grid.replaceChildren();
  items.forEach((item) => {
    const card = node('div', 'lp-item-card');
    const art = node('span', 'lp-item-art');
    const image = node('img');
    image.src = item.imageUrl;
    image.alt = `${item.title} pixel art ${String(item.subtitle || 'item').toLowerCase()}`;
    image.width = 96;
    image.height = 96;
    image.decoding = 'async';
    art.append(image);
    card.append(art, node('span', 'lp-item-name', item.title));
    if (item.subtitle) card.append(node('span', 'lp-item-tag', item.subtitle));
    grid.append(card);
  });
}

function renderTools(tools) {
  const grid = byId('tool-grid');
  if (!grid) return;
  grid.replaceChildren();
  tools.forEach((tool) => {
    const card = node('a', 'lp-tool-card');
    card.href = tool.file;
    const image = node('img', 'lp-tool-icon');
    image.src = tool.icon;
    image.alt = '';
    image.width = 64;
    image.height = 64;
    image.decoding = 'async';
    const text = node('span', 'lp-tool-text');
    text.append(
      node('span', 'lp-tool-name', tool.name),
      node('span', 'lp-tool-desc', tool.description),
      node('span', 'lp-tool-cta', `Open ${tool.name}`),
    );
    card.append(image, text);
    grid.append(card);
  });
}

function renderFaqs(faqs) {
  const list = byId('faq-list');
  if (!list) return;
  list.replaceChildren();
  faqs.forEach((faq) => {
    const item = node('details', 'lp-faq-item');
    item.append(node('summary', '', faq.question), node('p', 'lp-faq-a', faq.answer));
    list.append(item);
  });
}

async function boot() {
  initSite();
  try {
    const response = await fetch(apiUrl('/api/content'));
    if (!response.ok) throw new Error(`Content request failed (${response.status})`);
    const content = await response.json();
    const settings = content.settings || {};

    setText('hero-title', settings['home.hero_title']);
    setText('hero-accent', settings['home.hero_accent']);
    setText('hero-subtitle', settings['home.hero_subtitle']);
    setText('hero-note', settings['home.hero_note']);
    setText('pricing-intro', settings['home.pricing_intro']);
    setText('pricing-note', settings['home.pricing_note']);

    const tools = Array.isArray(content.tools) ? content.tools : [];
    renderPlans(Array.isArray(content.plans) ? content.plans : []);
    renderDock(tools);
    setText('tool-count', String(tools.length));
    renderCharacters(content.showcase?.characters || []);
    renderWorlds(content.showcase?.worlds || []);
    renderStyles(Array.isArray(content.styles) ? content.styles : []);
    renderItems(content.showcase?.items || []);
    renderTools(tools);
    renderFaqs(Array.isArray(content.faqs) ? content.faqs : []);
    document.body.dataset.contentReady = 'true';
  } catch (error) {
    const message = byId('content-error');
    if (message) message.classList.remove('hidden');
    console.error('Failed to load studio content', error);
  }
}

boot();
