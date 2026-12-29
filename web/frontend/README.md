# PixelForge Web Frontend

Static multi-page site, ready for Cloudflare Pages. No business data is embedded in the pages:
`index.html` exposes empty containers and `js/pages/home.js` renders hero copy, plans, FAQs, dock
shortcuts, showcase characters/worlds, styles, items and tools from `GET /api/content` (PostgreSQL).

```
web/frontend/
  index.html          landing page (hero + feature dock + page directory from /api/content)
  features.html       pipeline and feature walkthrough
  tools.html          full tool catalog from /api/content
  showcase.html       characters, worlds, styles and items from /api/content
  pricing.html        plans and credit explanation from /api/content
  faq.html            FAQ entries from /api/content
  desktop.html        desktop app and Device Sync guide
  studio.html         asset shelf and tool launcher
  character.html      character sprite generator
  background.html     background generator
  rotations.html      8-way rotations (PixelLab)
  civitai.html        Civitai models & styles
  animate.html        animation
  tileset.html        connected tilesets
  edit.html           text-guided sprite editing
  convert.html        image to pixel art
  utility.html        palette and cleanup utilities
  config.js           optional runtime API base
  _worker.js          Cloudflare Pages worker: proxies /api and /outputs to API_ORIGIN
  _headers            cache headers for assets/fonts
  css/                base tokens, hero, layout, components, page shells, pixel.css, redesign.css, marketing.css
  js/
    api.js            fetch client + API/asset URL helpers
    marketing.js      shared /api/content loader and renderers (plans, FAQ, showcase, styles, tools, dock)
    site.js           shared site bootstrap (providers, palettes, gallery, Civitai models)
    pages/            one entry module per page (home, features, tools, showcase, pricing, faq, desktop, studio, tool-page, account, admin, sync)
    tools/            one module per tool + registry
    ...
  assets/             hero art, showcase/ pixel art (characters, worlds, styles, items) and icons/ tool icons
  fonts/              bundled OFL fonts (Outfit, Pixelify Sans) + licenses
```

Every page loads `/config.js` and its page module with `<script type="module">`. Shared UI code lives in `js/`; page markup lives in the individual HTML files, and every page shares the same top navigation and footer.

Development preview is handled by the Express backend (`npm start`). For the Cloudflare Pages bundle, see `docs/DEPLOY_CLOUDFLARE.md`.
