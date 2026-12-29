# Architecture

```
Cloudflare Pages (web/frontend/)
   │  static HTML pages + ES modules
   │  _worker.js proxies /api/* and /outputs/* to API_ORIGIN
   ▼
Express API (web/server/)
   │
   ├─ routes/            health, models, generate, tools, jobs, gallery, civitai, download
   ├─ services/
   │   ├─ generation-service.js   create-sprite/background job orchestration
   │   ├─ generation-modes.js     character vs background prompts and cutout rules
   │   ├─ tools-service.js        character / animate / tileset / edit / utilities
   │   ├─ conversion-service.js   image → pixel art
   │   ├─ result-service.js       save single images or frame sets + gallery records
   │   ├─ civitai/                client, installed registry, download/install jobs
   │   ├─ providers/
   │   │   ├─ pixellab.js         PixelLab v2 (+ generic poll/base64 helpers)
   │   │   ├─ local.js            HTTP client for the PixelForge engine
   │   │   └─ index.js            provider registry
   │   ├─ imaging/                sharp resize, palette mapping, reduce colors, base64
   │   ├─ job-store.js            in-memory job state (1 h TTL)
   │   ├─ gallery-store.js        JSON metadata index
   │   └─ output-store.js         guarded file IO under data/outputs
   └─ engine/                     Python FastAPI + Diffusers (web/engine/)
```

## Frontend structure (multi-page)

Each page is a separate HTML file in `web/frontend/` with its own metadata and static markup:

| Page | Purpose |
| --- | --- |
| `index.html` | Home: hero, tool directory, recent work |
| `studio.html` | Asset shelf, preview, and tool launcher |
| `character.html` | Character sprite generator |
| `background.html` | Background generator |
| `rotations.html` | 8-way rotations |
| `civitai.html` | Civitai models and styles |
| `animate.html` / `tileset.html` / `edit.html` / `convert.html` / `utility.html` | Remaining tools |

Shared behavior lives in ES modules:

- `js/site.js` - loads providers, palettes, gallery, installed models.
- `js/pages/tool-page.js` - boots a tool page using `body[data-tool]`, builds the form,
  and mounts custom panels (Civitai).
- `js/pages/studio.js` - asset shelf (preview + gallery with filters).
- `js/pages/home.js` - provider status and recent gallery items.
- `js/api.js` - fetch wrapper, optional `PIXELFORGE_API_BASE`, and asset URL rewriting.
- `js/tools/*` - one module per tool plus the registry and shared model fields.

The tool rail on every tool page is made of real links between the HTML pages. No
client-side router is required.

## Request flow

### Create sprite/background (text → image)

1. `POST /api/generate` validates and creates a job (`202 { jobId }`).
2. `generation-service` resolves installed Civitai models (if selected), applies the
   character/background prompt framing, and calls the selected provider.
3. Provider returns PNG buffers at the native sprite size.
4. Character cutout and optional palette mapping run centrally.
5. Files go to `data/outputs/<jobId>/NN.png`; gallery metadata is appended.
6. Browser polls `GET /api/jobs/:id` every 800 ms.

### PixelLab tools (character / animate / tileset / edit)

1. `POST /api/tools/<tool>` validates the payload and starts a job.
2. `tools-service` submits to PixelLab and polls `GET /v2/background-jobs/{id}`.
3. Character jobs then fetch `/v2/characters/{id}` for rotation URLs and download them.
4. Animation/edit jobs extract frame images from `last_response`.
5. `result-service.saveFrameSet()` writes every frame and stores one gallery record with a
   `frames` array; the UI animates that record in the preview.
6. Tileset jobs request `?layout=tileset15` and store the sheet as one image.

### Utilities (synchronous)

- Reduce colors: engine-side sharp/libvips or a named palette, or PixelLab `reduce-colors`.
- Remove background: PixelLab `remove-background` (image size read with sharp).
- Writes one gallery record and returns the URL.

## Provider contract

```js
{
  id, name,
  getStatus(): Promise<{ available, description, models, ... }>,
  generate(request, { onProgress }): Promise<{ images: Buffer[], meta: object }>,
  convert?(request): Promise<{ buffer: Buffer, meta: object }>
}
```

Cloud-only operations live in `providers/pixellab.js` as exported functions
(`createCharacter`, `animate`, `createTileset`, `editImage`, `removeBackground`,
`reduceColors`, `pollJob`, `base64FromJson`). `tools-service` orchestrates them.

The frontend reads `/api/models`, mounts the page's tool from
`web/frontend/js/tools/registry.js`, and renders its form from the field schema
(`web/frontend/js/form.js`). Adding a tool means one module, a registry entry, and an HTML page
or link; adding a provider means one adapter plus a registry entry.

## Cloudflare Pages boundary

`web/frontend/_worker.js` handles only two proxy prefixes (`/api/*`, `/outputs/*`) and forwards
them to `env.API_ORIGIN`; everything else is served with `env.ASSETS.fetch`. This keeps the
frontend origin-only and avoids CORS in production. See `docs/DEPLOY_CLOUDFLARE.md`.

## Storage

- `data/outputs/<jobId>/*.png` - sprites, character rotations, animation frames, tilesets.
- `data/gallery.json` - metadata index, including `frames[]` for animated assets.
- `data/models/installed.json` - installed Civitai checkpoints and LoRAs.
- Jobs are in-memory; a restart clears in-flight jobs but keeps saved assets and the index.
