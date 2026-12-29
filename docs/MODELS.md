# Pixel-art models used by this project

Research summary as of 2026. No model weights are bundled; the local engine downloads
them from Hugging Face on first run, and PixelLab is called over its API.

## 1. PixelLab (cloud, recommended quality)

PixelLab trains purpose-built pixel-art models. Their v2 API is what this project targets.

| Endpoint | What it does | Used here for |
| --- | --- | --- |
| `POST /v2/create-image-pixen` | Fast text → pixel image, 16–768 px, transparent background, outline/detail/view controls | "Fast" quality mode |
| `POST /v2/generate-image-v2` | Higher-quality async text → pixel image, optional palette | "Pro" quality mode |
| `POST /v2/image-to-pixelart` | Trained image → pixel-art conversion | Image → Pixel (PixelLab) |
| `POST /v2/create-character-v3` | 8-direction game character + animations | Roadmap |
| `POST /v2/create-tileset` | Connected Wang tilesets | Roadmap |

- Docs: <https://www.pixellab.ai/docs>
- API reference: <https://api.pixellab.ai/v2/docs>
- Token: <https://pixellab.ai/account>
- Python SDK: `pip install pixellab`

Set `PIXELLAB_TOKEN` in `.env`.

## 2. Local open model (default: custom pixel-art LoRA v5)

| Piece | Repo | Notes |
| --- | --- | --- |
| Base | `stabilityai/stable-diffusion-xl-base-1.0` | SDXL |
| Pixel LoRA | `training/output/lora_real_v5` (custom) | Rank 32, trained on 6,079 real CC0 assets (sprites, backgrounds, UI, icons/cursors); `PX_LORA_SCALE=1.0` |
| Extra style LoRA | Optional Civitai SDXL LoRA | Stacked via `extra` adapter when selected in the studio |
| Speed LoRA | `latent-consistency/lcm-lora-sdxl` | Optional fast mode (8 steps, guidance ~1.5) |
| VAE | `madebyollin/sdxl-vae-fp16-fix` | avoids fp16 artifacts |

Pipeline guidance this project follows:

- Generate at 1024 px, then run `finish_pixel_art` (`backend/engine/postprocess.py`):
  canvases ≥384 px snap to a **2px pixel grid** with nearest upscaling, and colours are
  quantized without dithering (20–32 flat colours) so edges stay hard and crisp.
- LoRA strength 1.0.
- Standard sampling (default): 20 steps, guidance scale 6.5 for the sharpest pixel-art detail.
- Optional fast mode (`PX_USE_LCM=1`): LCM-LoRA at 8 steps, guidance scale 1.5 (softer detail).
- Prompt framing in `backend/server/services/generation-modes.js` appends crisp-edge cues
  (`crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing`) and negatives
  (`soft edges, anti-alias, mixed pixels`), which measurably raises sprite sharpness.
- No trigger word required; simple prompts work best.

Fits comfortably on an RTX 3060 12 GB in fp16.

### Training history

- `lora_real_v1` (1,200 steps, 2,797 sprites) → `lora_real_v2` (+2,500 steps on 5,034
  sprites, LR 5e-5) was the long-time champion. v3 (+2,500 steps, LR 3e-5) drifted and
  was rejected. v4 (+900 steps, LR 1e-5, crisp-edge caption cues) tied v2 at step 300 and
  was kept as evaluation data only.
- **`lora_real_v5` is the active champion**: +1,000 steps from v2 at LR 1e-5 with crisp
  caption cues on the expanded **6,079-image** dataset (5,093 sprites, 228 backgrounds,
  454 UI elements, 304 icons/cursors, all CC0). Evaluation across characters, item, icon
  and two backgrounds showed v2-level character/item quality, slightly sharper skeleton
  and backgrounds, and new category coverage. See `training/README.md`,
  `training/output/eval_real_v5/` and `training/dataset/SOURCES.md`.

### Other trained open options

| Model | Base | Type | Notes |
| --- | --- | --- | --- |
| `artificialguybr/PixelArtRedmond` | SDXL | LoRA | Alternative pixel style |
| `nerijs/pixel-art-xl` | SDXL | LoRA | Alternative fallback style; installable as a Civitai style LoRA in the studio |
| Limbicnation `pixel-art-lora` | FLUX.2-klein-4B | LoRA | Game sprites with alpha; experimental |
| Retro Diffusion | - | hosted | Separate commercial service, not used here |

To switch LoRAs, set `PX_LORA_REPO` and `PX_LORA_WEIGHT` in the engine environment and
restart. See `backend/engine/README.md`.

## Licenses

- Custom `lora_real_v2` / `lora_real_v4`: trained from CC0-1.0 sprite packs; see `training/dataset/SOURCES.md`.
- `pixel-art-xl`: CreativeML OpenRAIL-M.
- SDXL base: CreativeML OpenRAIL++-M.
- LCM-LoRA: MIT.
- PixelLab: commercial API, governed by their terms; your API usage is billed to your
  account.

Check each model card before commercial use.
