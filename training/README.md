# Training a pixel-art LoRA on this machine

This folder trains a **custom SDXL LoRA** on top of
`stabilityai/stable-diffusion-xl-base-1.0`, using the same 12 GB RTX 3060 that runs
the studio. It is the realistic way to get a PixelLab-like custom model here.

> **Bootstrap caveat:** generating the dataset with the current local model and then
> training on it is self-distillation. It validates the pipeline and can lock a look
> (palette, outline, framing), but it will not invent a genuinely new style. For that,
> replace the bootstrap images with your own art.

## Layout

```
training/
├── prompts/style_prompts.txt        prompts for the bootstrap set
├── scripts/
│   ├── generate_dataset.py          studio API → raw 128px sprites + captions
│   ├── prepare_dataset.py           raw → 512px train/10_style
│   ├── train_lora_sdxl.py           self-contained SDXL LoRA trainer
│   ├── evaluate_lora.py             base vs LoRA comparison grid
│   └── register_lora.py             writes PX_LORA_REPO into .env
├── config/kohya_lora_sdxl.toml      optional kohya sd-scripts config
├── dataset/                          generated (gitignored)
└── output/                           checkpoints + eval (gitignored)
```

## 1. Get real (non-AI) training data

The current pipeline uses **only human-made CC0 pixel art** - DCSS, Kenney, and
Lostgarden packs. No AI-generated or self-distilled images are included.

```powershell
.\.venv\Scripts\python.exe training\scripts\fetch_cc0_packs.py
```

It downloads the CC0-Public-Domain-Sprites archive once and extracts the curated
category-aware set to `training/dataset/real_expanded`: **6,079 images** - 5,093
sprites, 228 backgrounds/parallax layers, 454 UI elements and 304 icons/cursors.
Sources, filters and category counts: [`dataset/SOURCES.md`](dataset/SOURCES.md).
The earlier sprite-only 5,034-image set can still be regenerated with
`--out training\dataset\real`.

> `fetch_hf_datasets.py` (Angais atlas / azygod icons) and `generate_dataset.py`
> (self-generated) are retained for experiments but are **not** used in the real-art
> run.

## 2. Prepare 512px training images

```powershell
.\.venv\Scripts\python.exe training\scripts\prepare_dataset.py `
  --raw training\dataset\real_expanded `
  --out training\dataset\train_expanded\10_style `
  --resolution 512
```

Writes 512×512 RGB images with matching captions: backgrounds are centre-cropped to a
square, all other categories are composited onto white. The expanded extraction gives
**6,079 images**. The earlier 5,034-image set lives at `training\dataset\train_real`.

## 3. Free the GPU

Stop the studio and the local engine before training. They hold roughly 7 GB of VRAM.

## 4. Train

Quick verification run (fewer steps):

```powershell
.\.venv\Scripts\python.exe training\scripts\train_lora_sdxl.py --steps 400 --resolution 512 --rank 16
```

Initial real-art run:

```powershell
.\.venv\Scripts\python.exe training\scripts\train_lora_sdxl.py `
  --dataset training\dataset\train_real\10_style `
  --steps 1200 --resolution 512 --rank 32 --alpha 32 --lr 1e-4 `
  --save-every 400 --output training\output\lora_real
```

Continue training from an existing kohya LoRA on the expanded 5,034-image set:

```powershell
.\.venv\Scripts\python.exe training\scripts\train_lora_sdxl.py `
  --dataset training\dataset\train_real\10_style `
  --resume training\output\lora_real_kohya `
  --output training\output\lora_real_v2 `
  --steps 2500 --resolution 512 --rank 32 --alpha 32 --lr 5e-5 `
  --save-every 500 --seed 44
```

The trainer writes kohya-format weights directly and caches latents/embeddings on disk
(`training/output/cache_<count>_<res>_<captions-hash>.pt`) so repeat runs skip re-encoding.
The cache key includes a hash of the captions, so changing caption cues automatically
rebuilds text embeddings. Use `--reuse-latents <old-cache.pt>` to keep the VAE latents
and only re-encode captions.

Crisp-edge continuation (v4-style gentle run - avoids the v3 drift that came from
resuming 2,500 steps at 3e-5):

```powershell
.\.venv\Scripts\python.exe training\scripts\train_lora_sdxl.py `
  --dataset training\dataset\train_real\10_style `
  --resume training\output\lora_real_v2 `
  --output training\output\lora_real_v4 `
  --steps 900 --resolution 512 --rank 32 --alpha 32 --lr 1e-5 `
  --caption-suffix "crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing" `
  --reuse-latents training\output\cache_5034_512.pt `
  --save-every 300 --seed 45 --warmup 0.08
```

Guidelines learned from the v2/v3 runs:

- Resume at **1e-5 or lower** for 600–1,000 steps; 3e-5 for 2,500 steps caused drift.
- Save every 300 steps and compare **every checkpoint** against the current champion.
- Append explicit crispness cues to captions so the LoRA learns hard pixel edges and
  pairs with the studio's generation prompt (`crisp pixels`, negative `blurry, anti-aliasing`).
- Serve outputs through `backend/engine/postprocess.py` (`finish_pixel_art`), which snaps
  large canvases to a 2px pixel grid and quantizes to 20–32 flat colours.

Output: `training/output/lora_real/` with `pytorch_lora_weights.safetensors` (~93 MB)
and `training_summary.json`. Intermediate checkpoints go to `step-*/`.

## 5. Convert to kohya format

The current trainer already writes kohya-format weights. This conversion is only needed
for the older PEFT-format `training/output/lora_real` output (the bundled engine loads
kohya-style LoRAs, same as `pixel-art-xl`):

```powershell
.\.venv\Scripts\python.exe training\scripts\convert_lora_to_kohya.py `
  --input training\output\lora_real\pytorch_lora_weights.safetensors `
  --output training\output\lora_real_kohya\pytorch_lora_weights.safetensors `
  --rank 32
```

Settings that fit 12 GB:

- resolution 512 (768 is possible but tighter)
- batch 1, gradient accumulation 1–4
- attention LoRA only (`to_q`, `to_k`, `to_v`, `to_out.0`)
- BF16, gradient checkpointing
- VAE + text encoders moved off the GPU after caching

If you hit OOM: keep 512, batch 1, and close other GPU apps.

## 6. Evaluate

```powershell
.\.venv\Scripts\python.exe training\scripts\evaluate_lora.py `
  --lora-dir training\output\lora_real_v2 --out training\output\eval_real_v2
```

Writes `training/output/eval_real_v2/compare.png` - top row base model, bottom row LoRA.

Compare the champion against a new run and every checkpoint on identical prompts:

```powershell
.\.venv\Scripts\python.exe training\scripts\evaluate_candidates.py `
  --candidates v2=training\output\lora_real_v2 `
  --candidates v4=training\output\lora_real_v4 `
  --out training\output\eval_real_v4
```

It writes `compare.png`, per-prompt PNGs and `metrics.json` (mean gradient sharpness,
edge density, colour count) using the same crisp-pixel post-processing as the engine.
Only register a new LoRA when it visibly beats the champion and its sharpness metrics
hold up; otherwise keep the champion.

### Run log

| Run | Data / setup | Result |
| --- | --- | --- |
| `lora_real` | 1,200 steps, 2,797 sprites, LR 1e-4 | Foundation |
| `lora_real_v2` | +2,500 steps from v1, 5,034 sprites, LR 5e-5 | Former champion - coherent, detailed sprites; base for v4/v5 |
| `lora_real_v3` | +2,500 steps from v2, LR 3e-5, no caption change | Rejected - drifted (duplicate wizard, muddier grass) |
| `lora_real_v4` | +900 steps from v2, LR 1e-5, crisp-edge captions, latent reuse | Not promoted - v4-300 tied v2 (mean sharpness 7.74 vs 7.73); v4-600/900 slightly softer. Kept as evaluation data |
| `lora_real_v5` | +1,000 steps from v2 (LR 1e-5, crisp captions) on expanded 6,079-image set: sprites + backgrounds + UI + icons | **Promoted** - characters/items hold v2 quality, skeleton and backgrounds slightly sharper (forest 7.01 vs 6.92, valley 6.39 vs 6.26), plus new background/UI/icon coverage. See `training/output/eval_real_v5/` |
| `lora_real_v6` | +1,500 steps from v5 on 6,774 images (1,000 steps, interrupted, then resumed from `step-01000` for 500 steps at LR 3e-6), Min-SNR gamma 5, noise offset 0.05, crisp captions | Not promoted - mean sharpness 8.79 vs v5 8.90, edge density 0.0930 vs 0.0953. Wizard and skeleton look cleaner, but metrics did not beat the champion. Kept as evaluation data in `training/output/lora_real_v6/` and `training/output/eval_real_v6/` |

v6 continuation command used after the interruption:

```powershell
.\.venv\Scripts\python.exe training\scripts\train_lora_sdxl.py `
  --dataset training\dataset\train_expanded\10_style `
  --extra-dataset training\dataset\train_extra\10_style `
  --resume training\output\lora_real_v6\step-01000 `
  --output training\output\lora_real_v6 `
  --cache training\output\cache_6774_512_26fc9e9f9c.pt `
  --steps 500 --resolution 512 --rank 32 --alpha 32 --lr 3e-6 --warmup 0.02 `
  --caption-suffix "crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing" `
  --min-snr-gamma 5 --noise-offset 0.05 --save-every 0 --seed 47
```

The bigger crispness win came from inference framing: appending
`crisp pixel art, sharp pixel edges, hard edges, no anti-aliasing` to the prompt and
`soft edges, anti-alias, mixed pixels` to the negative prompt (plus the 2px-grid
`finish_pixel_art` post-process). On v2 this lifted mean sharpness across wizard /
skeleton / cat-mage prompts from 7.4 to 8.4 and improved edge density without changing
the LoRA. That framing lives in `backend/server/services/generation-modes.js`.

Dedicated `item` and `icon` generation modes were added for the studio (simple-object
prompt framing and negatives), and all showcase art is regenerated through the local
engine with curated seeds before being copied into `frontend/assets/`.

## 7. Register it in the studio

```powershell
.\.venv\Scripts\python.exe training\scripts\register_lora.py `
  --lora-dir training\output\lora_real_v2 --scale 0.8
```

This sets `PX_LORA_REPO` / `PX_LORA_WEIGHT` / `PX_LORA_SCALE` in `.env`. Restart the
engine (or `Build.exe`) and local generation will use your LoRA with standard 20-step
sampling and the crisp-pixel post-process. To go back, point `PX_LORA_REPO` at
`nerijs/pixel-art-xl` and `PX_LORA_WEIGHT=pixel-art-xl.safetensors`.

## Use your own art instead

Put images and matching `.txt` captions into `training/dataset/raw/`, then run
`prepare_dataset.py` and train. Recommendations:

- 50–150 tight style images, or 300–1000 for broad coverage
- captions: subject first, then style words
- consistent palette/outline across the set
- remove watermarks and mixed-resolution junk

## Licenses

SDXL base: CreativeML OpenRAIL++-M. Your dataset must be yours or licensed for
training. The `pixel-art-xl` base LoRA is OpenRAIL-M; check its model card before
redistributing derivatives.
