# PixelForge engine

Runs the pixel-art model in its own Python process and exposes a small HTTP API that the Node server calls.

## Model

| Piece | Repo | Why |
| --- | --- | --- |
| Base | `stabilityai/stable-diffusion-xl-base-1.0` | SDXL base |
| Pixel LoRA | `nerijs/pixel-art-xl` | Best-known open pixel-art LoRA, trained for SDXL |
| Speed LoRA | `latent-consistency/lcm-lora-sdxl` | 8 steps instead of ~30 |
| VAE fix | `madebyollin/sdxl-vae-fp16-fix` | Avoids fp16 artifacts |

The first request downloads the base model (~7 GB). On an RTX 3060 12 GB this fits in fp16.

## Install (Windows / PowerShell)

```powershell
cd "E:\Bon Khách hàng\AI Pixel Art Creator"
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install torch --index-url https://download.pytorch.org/whl/cu124
pip install -r backend/engine/requirements.txt
```

> On this machine `python` may be the Microsoft Store alias; use `py` to create the venv.
> After activation, `.\.venv\Scripts\python.exe` is the correct interpreter.

Or run the helper:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-engine.ps1
```

## Run

```powershell
.\.venv\Scripts\Activate.ps1
python backend/engine/server.py
# optionally preload the model so the first web request is fast:
python backend/engine/server.py --preload
```

Health check: <http://127.0.0.1:8310/health>

## Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `PX_PORT` | `8310` | Engine port |
| `PX_BASE_MODEL` | `stabilityai/stable-diffusion-xl-base-1.0` | Any SDXL pipeline |
| `PX_LORA_REPO` | `nerijs/pixel-art-xl` | Pixel-art LoRA |
| `PX_LORA_WEIGHT` | `pixel-art-xl.safetensors` | File inside the LoRA repo |
| `PX_LORA_SCALE` | `1.2` | LoRA strength |
| `PX_USE_LCM` | `0` | Optional fast 8-step mode; standard 20-step sampling is sharper |
| `PX_USE_VAE_FIX` | `1` | Use fp16-fix VAE |
| `PX_WORK_RESOLUTION` | `1024` | Generation resolution before hard downscale |
| `PX_CPU_OFFLOAD` | `0` | Lower VRAM at the cost of speed |
| `PX_PRELOAD` | `0` | Load model at startup |
| `PX_MODELS_DIR` | `data/models` | Folder for Civitai checkpoints/LoRAs selectable per request |

## Alternate pixel LoRAs

Point `PX_LORA_REPO` / `PX_LORA_WEIGHT` at another SDXL pixel LoRA, for example
`artificialguybr/PixelArtRedmond`. Restart the engine afterward.
