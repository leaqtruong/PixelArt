# PixelForge Web

Everything the browser and web API need lives in this folder:

- `frontend/` - static multi-page site (14 HTML pages, CSS, ES modules, assets, fonts). Business data is not embedded in the pages; the homepage renders plans, FAQs, showcase items, styles, tools and site copy from `GET /api/content` (PostgreSQL).
- `server/` - Express API: auth, account, admin, content, generation, credits/plans, gallery, jobs, tools, Civitai, device sync. Data access lives in `server/db`.
- `engine/` - Python FastAPI + Diffusers inference engine (SDXL + PixelForge LoRA).
- `build.mjs` - web build check (`npm run web:build` / `npm run web:check`).
- `Build.exe` - web-only launcher: starts PostgreSQL, API and engine, verifies `/api/health`, opens the browser. `web\Build.exe --check` runs a cold self-test and prints `WEB_BUILD_CHECK_OK`. Source: `launcher/WebBuild.cs`.

Run from the repository root:

```powershell
.\web\Build.exe --check                # validate database + API + engine from cold
.\web\Build.exe                        # start the web studio only
npm run web:build                      # page/reference + server syntax checks
node web/server/index.js               # API only (PostgreSQL must be running)
.\.venv\Scripts\python.exe web/engine/server.py   # engine only
```

The root `Build.exe` starts this web stack and the desktop app in `app/` together.

Configuration is read from the root `.env` (see `.env.example`). Persistent data lives in PostgreSQL (`database/schema.sql`); generated PNGs live in `data/outputs/` and model weights in `data/models/`. See `docs/DATA_OWNERSHIP.md`.
