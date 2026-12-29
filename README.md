# PixelForge - AI Pixel Art Studio

A pixel-art studio for generating game-ready assets. One click starts PostgreSQL, the Node API,
the Python Diffusers engine (if installed), and opens Chrome. The frontend is a static
multi-page site ready for Cloudflare Pages; the backend is a separate Express API + engine.

It follows a **PixelLab-style workflow** and integrates PixelLab's real v2 API for the
tools that need their models. It is an independent project, not affiliated with PixelLab,
and does not copy their brand, assets, or source.

---

## Double-click start

Press **`Build.exe`** in this folder. It turns on the whole PixelForge system:

1. Install Node dependencies on the first run (`npm install`).
2. Start PostgreSQL 16 on `127.0.0.1:5433` if it is not already running and create the
   `pixelforge` database when missing. Portable binaries live in `pgsql\` and the cluster in
   `pixelforge-pgdata\` inside the project folder; override with `PIXELFORGE_PG_BIN` and
   `PIXELFORGE_PG_DATA`. On first run it also creates `.env` from `.env.example` with generated
   admin and demo passwords and prints them in the launcher window.
3. Start the web API from `web/server/index.js` on `http://127.0.0.1:4310` and verify through
   `/api/health` that it is connected to PostgreSQL with the full schema. If `DATABASE_URL` is
   set but PostgreSQL is unreachable, the API fails fast instead of silently switching databases.
4. Start the PixelForge engine from `web/engine/server.py` if `.venv` exists.
5. Launch the desktop client `app\dist\PixelForge.exe` when it has been built, and open the web
   studio in Chrome. Press Enter in the launcher window to stop the desktop app, engine, web server
   and the PostgreSQL process it started.

Two per-folder builds:

- `web\Build.exe`: web-only launcher (PostgreSQL + API + engine + browser).
  `web\Build.exe --check` runs a cold self-test and prints `WEB_BUILD_CHECK_OK`.
- `app\Build.exe`: builds `app\src` into `app\dist` and launches `PixelForge.exe`.
  `app\Build.exe --build-only` builds only; `app\Build.exe --check` verifies the binary.

Self-test of both together:

```powershell
.\Build.exe --check
```

It starts PostgreSQL, the API, the engine and the desktop app, verifies `/api/health` (PostgreSQL
engine, tables and foreign keys) and the PixelForge window title, prints `BUILD_CHECK_OK`, then
stops everything.

**Data ownership:** PostgreSQL is the single source of truth. The marketing pages (home, features,
tools, showcase, pricing, FAQ) read copy, plans, FAQs, dock shortcuts, showcase characters/worlds,
styles, items and tools from `GET /api/content`; gallery metadata lives in `studio.gallery_items`; accounts, credits, device
sync and encrypted provider keys live in the database. The web folder and desktop app do not embed
business data. Full mapping: [`docs/DATA_OWNERSHIP.md`](docs/DATA_OWNERSHIP.md).

If Chrome is not installed it falls back to your default browser. Logs go to `logs/`.

### Database commands

```powershell
npm run db:apply     # apply schema.sql (idempotent) + sync missing foreign keys
npm run db:sync      # add any foreign keys defined in schema.sql that the live DB lacks
npm run db:audit     # verify tables, columns, all foreign keys, orphan rows and seed data
```

The audit expects 89 tables across 8 schemas, 110 foreign keys, 0 orphan rows and 0 unlinked
id columns. `Build.exe` was compiled from `launcher/Build.cs` with the .NET Framework `csc.exe`.

### Manual start

```powershell
npm start                              # web studio / API (PostgreSQL must already be running)
py web/engine/server.py          # optional engine, separate terminal, separate terminal
```

Open <http://127.0.0.1:4310>. The server binds to loopback only, on non-standard
ports, so it won't collide with other local AI apps.

---

## Tools

| Tool | What it does | Provider |
| --- | --- | --- |
| **Character** | Text → character sprite, 16–128 px, transparent cutout, palettes, outline/view controls, seeds, variations; optional Civitai checkpoint/LoRA | PixelLab, PixelForge Engine |
| **Background** | Text → full-frame pixel-art environment/background on a square, 16:9 or 3:2 canvas; cutout/transparency disabled; optional Civitai checkpoint/LoRA | PixelLab, PixelForge Engine |
| **Rotations** | 8-direction (or 4-direction) game character rotations; optional reference sprite | PixelLab v3 |
| **Civitai** | Search or paste a Civitai model URL, browse SDXL checkpoints and style LoRAs, save them to the studio, manage installed models | Civitai API |
| **Animate** | One frame + text action → 4–16 animation frames, animated preview | PixelLab |
| **Tileset** | Two terrains → connected Wang tileset sheet (16/24/32/64 px) | PixelLab |
| **Edit** | Text-guided sprite editing ("give him a red cape") | PixelLab |
| **Convert** | Photo/illustration → pixel art | PixelLab or deterministic pixelation |
| **Utility** | Reduce colors onto a palette, or remove background | PixelForge Engine / PixelLab |

**Character vs Background** are separate generation modes (`kind: "character"` / `"background"`):
each adds its own prompt framing and negative prompt, and only Character runs the flat-background
cutout. Backgrounds are always saved full-frame and opaque.

Palettes: Game Boy, PICO-8, NES, CGA, Sweetie 16, Endesga 32, or auto.

Every result is written to `data/outputs/` as a lossless PNG and listed in **Your assets**,
where you can preview at 1×/2×/4×/8×, play animations frame-by-frame, download, or delete.
The preview offers **Download JPG** (flattened onto white, for sharing) and **PNG**
(lossless, keeps transparency). No WebP is written.

---

## Providers

| Provider | Needs | Best for |
| --- | --- | --- |
| **PixelLab (cloud)** | `PIXELLAB_TOKEN` | Highest quality, characters, animation, tilesets, editing, background removal |
| **Local SDXL** | Python engine + model download | Free unlimited sprite generation on your RTX 3060 |
| **Offline demo** | nothing | Instantly testing the UI |

### PixelLab (recommended for the full toolset)

1. Create a token at <https://pixellab.ai/account>.
2. Copy `.env.example` to `.env` and set:
   ```env
   PIXELLAB_TOKEN=your-token-here
   ```
3. Restart the studio (or press `Build.exe` again).

### Local model

Already installed in `.venv` on this machine. If you move the project:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-engine.ps1
```

The first local generation downloads:

| Piece | Repo |
| --- | --- |
| Base | `stabilityai/stable-diffusion-xl-base-1.0` |
| Pixel LoRA | `nerijs/pixel-art-xl` |
| Speed LoRA | `latent-consistency/lcm-lora-sdxl` (8 steps) |
| VAE fix | `madebyollin/sdxl-vae-fp16-fix` |

~7 GB, cached by Hugging Face after the first run. See [`engine/README.md`](engine/README.md)
and [`docs/MODELS.md`](docs/MODELS.md).

### Civitai models & styles

Open the **Civitai** tab in the tool rail:

1. Search by keyword (e.g. `pixel art`) or paste a model URL such as
   `https://civitai.com/models/120096?modelVersionId=135931`.
2. Switch **Type** between **Style LoRA** and **Checkpoint**, pick a version, and press
   **Download**. Progress is shown on the card; files stream into `data/models/`.
3. Installed models appear under **Installed models** and in the **Civitai checkpoint** /
   **Civitai style LoRA** selectors of the Character and Background forms.

Details:

- Only **SDXL-family** checkpoints/LoRAs (SDXL 1.0, Pony, Illustrious, NoobAI, Playground)
  with `.safetensors` files are listed. SD 1.5, Flux, SD 3 and video LoRAs are filtered out.
- NSFW models are filtered out by default. For login-gated models, add `CIVITAI_TOKEN` to `.env`.
- The built-in pixel style LoRA stays active (adjust **Pixel style strength**; `0` disables it)
  and a Civitai LoRA stacks on top (**Civitai LoRA strength**). Trigger words are prepended
  automatically when **Prepend Civitai trigger words** is checked.
- Selecting a checkpoint reloads the engine pipeline with that checkpoint instead of the SDXL
  base (first generation is slower); choose **Default SDXL base** to switch back.
- Model files live in `data/models/` and the registry in `data/models/installed.json`.
  Limit downloads with `CIVITAI_MAX_DOWNLOAD_MB` (default `12288`).

---

## Configuration (`.env`)

```env
HOST=127.0.0.1
PORT=4310
DEFAULT_PROVIDER=            # empty = auto (pixellab → local → demo)

DATABASE_URL=postgres://postgres@127.0.0.1:5433/pixelforge
APP_SECRET=                  # long random value for encrypting provider keys

ADMIN_EMAIL=admin@pixelforge.studio
ADMIN_PASSWORD=              # required, at least 12 characters, no hardcoded fallback
DEMO_EMAIL=demo@pixelforge.studio
DEMO_PASSWORD=               # required, at least 8 characters, no hardcoded fallback

PIXELLAB_TOKEN=
PIXELLAB_BASE_URL=https://api.pixellab.ai/v2

LOCAL_ENGINE_URL=http://127.0.0.1:8310

CIVITAI_TOKEN=              # optional, for login-gated Civitai downloads
CIVITAI_MAX_DOWNLOAD_MB=12288
```

Engine-side `PX_*` settings are documented in [`engine/README.md`](engine/README.md).

Generation requires a signed-in account. Starting a job atomically reserves one credit from
`billing.credit_balances`; failed jobs refund that credit automatically, and requests are
rejected with 402 when the balance is zero. Plan limits come from `billing.plans` (canvas size
is capped by `max_resolution`). Paid tiers are shown for comparison only and no payment
checkout is enabled in this build. PixelLab Cloud tools require `PIXELLAB_TOKEN` and a signed-in
account; without a token their endpoints return a clear 503 before any job starts.

---

## Training your own pixel-art LoRA

The studio can train a **custom SDXL LoRA** on this machine and then use it as its own
model. Full guide: [`training/README.md`](training/README.md).

```powershell
# 1. fetch CC0 pixel art (sprites, backgrounds, UI, icons)
.\.venv\Scripts\python.exe training\scripts\fetch_cc0_packs.py

# 2. make 512px training images (6,079 base + 695 extra = 6,774)
.\.venv\Scripts\python.exe training\scripts\prepare_dataset.py `
  --raw training\dataset\real_expanded `
  --out training\dataset\train_expanded\10_style --resolution 512
.\.venv\Scripts\python.exe training\scripts\prepare_dataset.py `
  --raw training\dataset\real_extra `
  --out training\dataset\train_extra\10_style --resolution 512

# 3. stop the studio + engine, then train (or --resume an existing kohya LoRA)
.\.venv\Scripts\python.exe training\scripts\train_lora_sdxl.py `
  --dataset training\dataset\train_expanded\10_style `
  --extra-dataset training\dataset\train_extra\10_style `
  --steps 1500 --rank 32 --alpha 32 --lr 1e-5 `
  --caption-suffix "crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing" `
  --min-snr-gamma 5 --noise-offset 0.05 --output training\output\lora_real_v6

# 4. (optional) convert an older PEFT-format LoRA to kohya format
#    The current trainer writes kohya weights directly; this is only for the initial lora_real output.
.\.venv\Scripts\python.exe training\scripts\convert_lora_to_kohya.py `
  --input training\output\lora_real\pytorch_lora_weights.safetensors `
  --output training\output\lora_real_kohya\pytorch_lora_weights.safetensors --rank 32

# 5. compare base vs LoRA
.\.venv\Scripts\python.exe training\scripts\evaluate_lora.py `
  --lora-dir training\output\lora_real_v2 --out training\output\eval_real_v2

# 6. register it in the studio and restart Build.exe
.\.venv\Scripts\python.exe training\scripts\register_lora.py `
  --lora-dir training\output\lora_real_v2 --scale 0.8
```

On a 12 GB RTX 3060: rank-32 attention LoRA, 512 px, batch 1, BF16, ~1.8 s per step.

> The training set is **real, non-AI CC0 art** only - DCSS, Kenney, Lostgarden, Pixel-boy,
> Pixel Frog and small effect packs (6,774 images: sprites, backgrounds, UI, icons). The
> synthetic HF sets and self-generated sprites are excluded (see `training/dataset/SOURCES.md`).
> Active LoRA v5 was trained on 6,079 images. v6 extends the recipe to 6,774 images for 1,500
> steps and is evaluated as a non-promoted candidate: mean sharpness 8.79 vs v5 8.90, so v5 stays active.

## Project structure

```
AI Pixel Art Creator/
├── Build.exe                  root launcher: PostgreSQL + web + engine + desktop app
├── package.json / .env.example
├── wrangler.toml              Cloudflare Pages config (output: web/frontend/)
├── web/
│   ├── Build.exe              web-only launcher (PostgreSQL + API + engine + browser)
│   ├── build.mjs              web build check (pages, refs, server syntax)
│   ├── README.md
│   ├── frontend/              static site (20 pages): index, features, tools, showcase, pricing, faq, desktop,
│   │                          studio, tool pages, account, sync, admin + CSS/JS/assets/fonts
│   └── server/                Express API
│       ├── index.js / app.js / config.js / logger.js
│       ├── db/                PostgreSQL/Drizzle schema, seeds, credentials validation
│       ├── routes/            health, content, auth, account, admin, generate, tools, jobs, gallery, sync, client, civitai, download
│       ├── services/          billing, generation, gallery-store (DB), tools, sync, civitai, providers, imaging
│       └── utils/
│   └── engine/                Python FastAPI + Diffusers (server.py, pipeline.py, postprocess.py, config.py)
├── app/
│   ├── Build.exe              builds app/src into app/dist and launches the desktop app
│   ├── Start-PixelForge.cmd
│   ├── README.md
│   ├── src/                   WinUI 3 desktop source (PixelForge.exe, backend, CLI; MIT attribution preserved)
│   └── dist/                  compiled app (gitignored)
├── database/
│   ├── schema.sql             89 tables across 8 schemas, 110 foreign keys
│   ├── apply.mjs              apply schema + sync foreign keys
│   ├── sync-constraints.mjs   idempotent foreign-key sync
│   ├── audit.mjs              database integrity audit
│   └── README.md
├── launcher/                  Build.cs, WebBuild.cs, AppBuild.cs
├── data/                      binary files only: outputs/ (PNGs), models/
├── docs/                      DATA_OWNERSHIP.md, DEPLOY_CLOUDFLARE.md, ARCHITECTURE.md, MODELS.md
├── training/                  custom LoRA pipeline (dataset/ and output/ gitignored)
├── scripts/                   setup-engine.ps1, start-engine.ps1, start/stop-postgres.ps1
├── pgsql/                     portable PostgreSQL binaries (gitignored)
├── pixelforge-pgdata/         PostgreSQL cluster for local runs (gitignored)
└── logs/                      created by launchers (gitignored)
```

### Cloudflare Pages

`web/frontend/` is a static multi-page bundle. `web/frontend/_worker.js` forwards `/api/*` and
`/outputs/*` to the backend URL in the `API_ORIGIN` Pages environment variable, so the
browser stays on one origin. Deploy the API separately (Node + persistent `data/` volume,
with the engine alongside for generation), then deploy the frontend with
`npx wrangler pages deploy frontend` and set `API_ORIGIN`. Full guide:
[`docs/DEPLOY_CLOUDFLARE.md`](docs/DEPLOY_CLOUDFLARE.md).

---

## HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Server, provider and database status (engine, tables, foreign keys) |
| `GET` | `/api/models` | Providers, models, chosen default |
| `GET` | `/api/palettes` | Palette definitions (hex) |
| `POST` | `/api/generate` | Character or background job (`kind`) |
| `GET` | `/api/civitai/search` | Search Civitai or resolve a Civitai model URL |
| `GET` | `/api/civitai/models` | Installed Civitai models |
| `POST` | `/api/civitai/install` | Queue a Civitai model download job |
| `DELETE` | `/api/civitai/models/:id` | Remove an installed model and its file |
| `POST` | `/api/tools/character` | Character v3 job |
| `POST` | `/api/tools/animate` | Animation job |
| `POST` | `/api/tools/tileset` | Tileset job |
| `POST` | `/api/tools/edit` | Text edit job |
| `POST` | `/api/tools/utility` | Reduce colors / remove background |
| `POST` | `/api/convert` | Image → pixel art |
| `GET` | `/api/jobs/:id` | Poll job status / images / progress |
| `GET` | `/api/gallery` | Stored asset metadata |
| `DELETE` | `/api/gallery/:id` | Delete asset + file |
| `GET` | `/outputs/...` | Generated PNGs |

---

## PixelLab feature coverage

PixelLab's own product is much larger (map editor, Aseprite extension, UI kits, music,
MCP, etc.). This studio covers the core asset-generation workflow:

- ✅ text → sprite, image → pixel art, palettes, transparent backgrounds
- ✅ 4/8-direction characters, text animation, connected tilesets, text editing
- ✅ reduce colors, remove background, seed/variation control, asset gallery
- ⬜ map painting/rooms, Aseprite plugin, UI/font/music tools, MCP server

Cloud-only tools show an amber dot and a clear message until `PIXELLAB_TOKEN` is set.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Build.exe` says server did not start | Check `logs/server.log`; run `npm install` manually |
| Launcher error about PostgreSQL | Check `logs/postgres.log`, or set `PIXELFORGE_PG_BIN` / `PIXELFORGE_PG_DATA` |
| `npm run db:audit` fails | Run `npm run db:apply` to add missing foreign keys, then re-run the audit |
| PixelForge Engine is not ready | Start `.\.venv\Scripts\python.exe web/engine/server.py`, or rerun `Build.exe` |
| First engine generation is slow | Model download/load; watch `logs/engine.log` |
| CUDA out of memory | `PX_CPU_OFFLOAD=1`, lower `PX_WORK_RESOLUTION` to 768, or close other GPU apps |
| PixelLab tool says not configured | Add `PIXELLAB_TOKEN` to `.env` and restart |
| Civitai search returns nothing | Only SDXL-family models with `.safetensors` files are shown; try another query or paste a model URL |
| Civitai download fails (401/403) | Add `CIVITAI_TOKEN` to `.env` and restart (login-gated models) |
| Custom checkpoint fails to load | Use an SDXL 1.0-family `.safetensors` checkpoint; see `logs/engine.log` |
| Port already in use | Change `PORT` in `.env`, or stop the other process |
| Stale UI after editing files | Hard refresh (Ctrl+F5); static assets revalidate |

### Design notes

- **Modular by design**: routes, providers, imaging, storage, form engine, and each tool
  are separate modules. No monolith.
- **One pipeline**: palette mapping, storage, gallery metadata and job polling are shared by
  every tool and provider.
- **Graceful degradation**: missing token or engine gives an actionable status/error; pages
  still render and the asset shelf keeps working. A configured database is never swapped
  silently: the server fails fast if its PostgreSQL URL is unreachable.
- **Multi-page frontend**: each tool is its own HTML page with a shared bootstrap module,
  so the browser loads only the page it needs.
