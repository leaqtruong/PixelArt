# Deploying PixelForge on Cloudflare Pages

The repository is split into two deployables:

```
web/frontend/    static multi-page site (20 HTML pages: home, features, tools, showcase, pricing, faq, desktop, tool pages, Account, Sync, Admin + CSS, ES modules, assets, fonts)
backend/     Express API + Diffusers engine
database/    PostgreSQL schema (8 schemas, 89 tables), migration/validation script, docs
client/      PixelForge desktop client source (based on PixelForge, MIT)
web/frontend/_worker.js   Cloudflare Pages worker that proxies /api and /outputs to the API
```

Cloudflare Pages serves `web/frontend/` and runs `web/frontend/_worker.js` at the edge. When `API_ORIGIN` is set, requests to `/api/*` and `/outputs/*` are forwarded to your running backend, so the browser only talks to one origin.

## 0. Database, accounts and admin (production)

PixelForge ships with an 8-schema, 86-table PostgreSQL database (`database/schema.sql`) and full customer/admin auth.

1. Create a PostgreSQL database (Neon, Supabase, Railway, RDS, etc.) and copy its connection string into `DATABASE_URL`.
2. Set auth secrets in the backend environment:
   - `DATABASE_URL=postgres://…` (omit to use the embedded PGlite database in `data/pixelforge-db/`)
   - `APP_SECRET=<long random string>` - encrypts stored AI provider keys
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` - seeded administrator account (change the default password)
   - `DEMO_EMAIL` / `DEMO_PASSWORD` - optional sample customer
   - `NODE_ENV=production`
3. Apply the schema (idempotent):
   ```bash
   npm install
   npm run db:apply
   ```
4. Start the API: `npm start` (listens on `HOST`/`PORT`; set `HOST=0.0.0.0` on a server). On first boot the server applies the schema automatically if missing, seeds roles/plans/palettes/providers/feature flags, and creates the admin + sample accounts.

Customer pages: `/account.html` (register, sign in, profile, preferences, generations, API keys, encrypted AI provider keys, credits). Admin dashboard: `/admin.html` (overview charts, users/roles/suspension, generations, model registry, feature flags, support tickets, audit log, database schema map).

Auth uses an HTTP-only `pf_session` cookie (SameSite=Lax; `Secure` when `NODE_ENV=production` or behind HTTPS). Through the Cloudflare Pages worker, `/api/*` is same-origin so cookies work without extra CORS setup. For direct cross-origin API calls, the backend echoes the request origin with `Access-Control-Allow-Credentials: true` - set `window.PIXELFORGE_API_BASE` in `web/frontend/config.js` only when using HTTPS on both origins.

## 1. Deploy the backend

The API is a normal Node 18+ service. It needs a persistent disk for `data/` (SQLite-style PGlite DB when `DATABASE_URL` is omitted, generated outputs, gallery, installed models) and, for AI generation, the Python engine from `web/engine/` with CUDA/CPU and model files available.

```bash
npm install
npm run db:apply                # only needed when DATABASE_URL points at Postgres
npm start                       # listens on HOST/PORT (default 127.0.0.1:4310; set HOST=0.0.0.0 on a server)
```

Run the engine next to it when GPU generation is needed:

```bash
.venv/Scripts/python.exe web/engine/server.py      # Windows
.venv/bin/python web/engine/server.py              # Linux/macOS
```

Set any provider secrets on the backend environment (for example `PIXELLAB_TOKEN`, `CIVITAI_TOKEN`). CORS is enabled, so the frontend can also call this API directly if you prefer.

## 2. Deploy the frontend to Cloudflare Pages

### Option A - Wrangler direct upload (fastest)

```bash
npx wrangler login
npx wrangler pages deploy frontend --project-name pixelforge-studio
```

Then set the backend URL as a Pages environment variable (not a build-time variable):

- Dashboard: **Workers & Pages → pixelforge-studio → Settings → Variables and Secrets → Add `API_ORIGIN`**
- Or CLI:

```bash
npx wrangler pages secret put API_ORIGIN --project-name pixelforge-studio
```

Use the public origin of your backend, for example `https://pixelforge-api.example.com` (no trailing slash). Redeploy after changing the variable if needed.

### Option B - Git integration

Connect the repository in Cloudflare Pages:

- Build command: *(leave empty)*
- Build output directory: `frontend`
- Environment variable: `API_ORIGIN = https://your-backend.example.com`

`wrangler.toml` already sets `pages_build_output_dir = "frontend"` and the project name for Wrangler.

### Option C - Call the API directly

If you are not using the `/api` proxy, edit `web/frontend/config.js`:

```js
window.PIXELFORGE_API_BASE = "https://your-backend.example.com";
```

The API sends CORS headers, and image URLs are rewritten automatically by `web/frontend/js/api.js`.

## Local verification of the Pages bundle

```bash
# .dev.vars (copy .dev.vars.example) should contain:
# API_ORIGIN=http://127.0.0.1:4310
npm start                              # backend on :4310
npx wrangler pages dev frontend        # Pages dev server with _worker.js
```

If `API_ORIGIN` is missing, the worker returns a JSON 503 with a clear message and static pages still load.

## Caching

`web/frontend/_headers` sets long-lived immutable caching for `/assets/*` and `/fonts/*`. All other files revalidate so new HTML/JS/CSS is picked up immediately.
