import { Router } from 'express';
import { getDb } from '../db/index.js';

export const contentRouter = Router();

contentRouter.get('/content', async (_req, res, next) => {
  try {
    const db = await getDb();
    const [settingsResult, plansResult, faqsResult, showcaseResult, stylesResult, toolsResult] = await Promise.all([
      db.query('SELECT key, value FROM support.settings ORDER BY key'),
      db.query(
        `SELECT code, name, description, price_cents, currency, interval, generation_quota, max_loras, max_resolution, features
         FROM billing.plans WHERE active = true ORDER BY price_cents, id`,
      ),
      db.query('SELECT category, question, answer FROM support.faq_entries WHERE published = true ORDER BY sort_order, id'),
      db.query(
        `SELECT title, subtitle, category, image_url, featured, sort_order
         FROM studio.showcase_items WHERE published_at IS NOT NULL ORDER BY sort_order, id`,
      ),
      db.query(
        `SELECT sp.slug, sp.name, sp.prompt, sp.preview_url, sp.palette_slug, COALESCE(p.colors, '[]'::jsonb) AS colors
         FROM studio.style_presets sp
         LEFT JOIN studio.palettes p ON p.slug = sp.palette_slug
         WHERE sp.is_public = true AND sp.preview_url IS NOT NULL
         ORDER BY sp.id`,
      ),
      db.query(
        `SELECT slug, name, file, icon, description, dock_name, dock_sub, dock_image, dock_featured
         FROM studio.tools WHERE active = true ORDER BY sort_order, id`,
      ),
    ]);

    const settings = Object.fromEntries(settingsResult.rows.map((row) => [row.key, row.value]));
    const showcase = { characters: [], worlds: [], items: [] };
    for (const row of showcaseResult.rows) {
      if (!showcase[row.category]) continue;
      showcase[row.category].push({
        title: row.title,
        subtitle: row.subtitle || '',
        category: row.category,
        imageUrl: row.image_url || '',
        featured: Boolean(row.featured),
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      settings,
      plans: plansResult.rows.map((row) => ({
        code: row.code,
        name: row.name,
        description: row.description || '',
        priceCents: Number(row.price_cents) || 0,
        currency: row.currency || 'USD',
        interval: row.interval || 'month',
        quota: Number(row.generation_quota) || 0,
        maxLoras: Number(row.max_loras) || 0,
        maxResolution: Number(row.max_resolution) || 512,
        features: Array.isArray(row.features) ? row.features : [],
      })),
      faqs: faqsResult.rows.map((row) => ({ category: row.category || '', question: row.question, answer: row.answer })),
      showcase,
      styles: stylesResult.rows.map((row) => ({
        slug: row.slug,
        name: row.name,
        prompt: row.prompt || '',
        previewUrl: row.preview_url,
        paletteSlug: row.palette_slug || null,
        colors: Array.isArray(row.colors) ? row.colors : [],
      })),
      tools: toolsResult.rows.map((row) => ({
        slug: row.slug,
        name: row.name,
        file: row.file,
        icon: row.icon || '',
        description: row.description,
        dockName: row.dock_name || '',
        dockSub: row.dock_sub || '',
        dockImage: row.dock_image || '',
        dockFeatured: Boolean(row.dock_featured),
      })),
    });
  } catch (error) {
    next(error);
  }
});
