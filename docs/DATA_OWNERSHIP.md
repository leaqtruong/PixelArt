# Data ownership: database, web and app

PixelForge keeps all business data in PostgreSQL. The web site and the desktop app are clients:
they render data fetched from the API and never embed catalog, pricing, account, credit or asset data.

## Database (PostgreSQL, `database/schema.sql`)

The single source of truth. 8 schemas, 89 tables, 110 foreign keys (checked by `npm run db:audit`).

| Data | Tables |
| --- | --- |
| Accounts, profiles, preferences, roles, sessions, API keys, devices, pairing codes | `identity.*` |
| Plans, subscriptions, credit balances, credit transactions, usage events, invoices | `billing.*` |
| Homepage plans, FAQ entries, site settings and hero/pricing copy | `billing.plans`, `support.faq_entries`, `support.settings` |
| Showcase characters, worlds and items, tool catalog, dock shortcuts, style presets, palettes | `studio.showcase_items`, `studio.tools`, `studio.style_presets`, `studio.palettes` |
| Generated gallery metadata and files index | `studio.gallery_items` |
| Generation history, assets, projects, model registry | `studio.generations`, `studio.assets`, `studio.projects`, `studio.model_versions` |
| Training datasets, runs, checkpoints, metrics, evaluations | `training.*` |
| Synced AI provider keys (encrypted), conversations, messages, workspaces | `ai.*` |
| Community, support, analytics | `community.*`, `support.*`, `analytics.*` |

Rules:

- Web pages and the desktop app must read catalog/account data through `/api/*`.
- New persistent data needs a table in `database/schema.sql` with foreign keys, then `npm run db:apply`.
- Files on disk (`data/outputs/*.png`, `data/models/*`) are binary blobs only. Their metadata lives in
  `studio.gallery_items`, `studio.generations`, `studio.assets` and `data/models/installed.json` for Civitai downloads.
- `data/gallery.json` is legacy import input only. Existing items are imported into
  `studio.gallery_items` once, then the file is removed.

## Web (`web/`)

- `web/frontend/`: static pages, CSS, JS modules, fonts and image binaries. No business data is embedded.
  `index.html` contains empty containers; `home.js` calls `GET /api/content` and renders hero copy,
  plans, dock shortcuts, showcase characters/worlds, styles, items, tools and FAQs from PostgreSQL.
- `web/server/`: Express API (auth, account, admin, content, generation, gallery, device sync, Civitai,
  tools), credits/plan enforcement, PostgreSQL access and the content endpoint.
- `web/engine/`: Python FastAPI + Diffusers inference engine. Holds no persistent user data.
- `web/Build.exe`: starts PostgreSQL, the API, the engine and opens the web studio (web only).
- `npm run web:build` validates pages and server module syntax.

## App (`app/`)

- `app/src/`: PixelForge Desktop client source (WinUI 3 / .NET 10). It talks to the same API and PostgreSQL
  data through `Account` and `Device Sync` (pairing code or account login). It does not bundle plans,
  showcase catalog, FAQ, credits or provider keys.
- Client-local storage is limited to device preferences and local harness state (window layout, local
  settings); synced business data is stored on the server in `identity.*`, `billing.*`, `ai.*`.
- `app/Build.exe`: builds the client from `app/src` into `app/dist` and launches `app/dist/PixelForge.exe`.
- `app/Build.exe --build-only`: build only.
- `app/Start-PixelForge.cmd`: launch the built client without rebuilding.

## Root launcher

`Build.exe` at the project root starts the database, API and engine, verifies `/api/health`
(PostgreSQL, tables, foreign keys), opens the browser and launches `app/dist/PixelForge.exe`.
`Build.exe --check` runs a full cold self-test of web plus desktop app and shuts everything down.

## What is intentionally still local client/UI state

- AI engine model weights and caches (`training/`, `data/models/`, `.venv/`).
- Desktop app device preferences and in-progress local UI state.
- Static UI copy that is not catalog data (section headings, button labels, legal-style descriptions).
