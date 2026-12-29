# PixelForge Web Frontend

Static multi-page site, ready for Cloudflare Pages. No business data is embedded in the pages:
`index.html` exposes empty containers and `js/pages/home.js` renders hero copy, plans, FAQs, dock
shortcuts, showcase characters/worlds, styles, items and tools from `GET /api/content` (PostgreSQL).

```
web/frontend/
  index.html          landing page (data rendered from /api/content)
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
  css/                base tokens, hero, layout, components, page shells, pixel.css art direction
  js/
    api.js            fetch client + API/asset URL helpers
    site.js           shared site bootstrap (providers, palettes, gallery, Civitai models)
    pages/            one entry module per page type (home, studio, tool-page)
    tools/            one module per tool + registry
    ...
  assets/             hero art, showcase/ pixel art (characters, worlds, styles, items) and icons/ tool icons
  fonts/              bundled OFL fonts (Outfit, Pixelify Sans) + licenses
```

Every page loads `/config.js` and its page module with `<script type="module">`. Shared UI code lives in `js/`; page markup lives in the individual HTML files.

Development preview is handled by the Express backend (`npm start`). For the Cloudflare Pages bundle, see `docs/DEPLOY_CLOUDFLARE.md`.
