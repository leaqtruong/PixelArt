# Backend

Two services live here:

- `server/` - Express API for generation, gallery, jobs, tools, downloads, Civitai search/install, and static preview in development.
- `engine/` - FastAPI wrapper around SDXL + LoRA (Diffusers) on the GPU or CPU.

Run from the repository root:

```bash
npm start                              # API on http://127.0.0.1:4310
.venv/Scripts/python.exe backend/engine/server.py   # engine on http://127.0.0.1:8310 (Windows)
```

Runtime data stays in the repository-level `data/` directory:

```
data/
  gallery.json
  outputs/
  models/
    installed.json
```

Configuration is read from the root `.env` (see `.env.example`). Provider secrets (`PIXELLAB_TOKEN`, `CIVITAI_TOKEN`) belong on the backend environment.
