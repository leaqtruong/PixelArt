"""Compare LoRA candidates on the same prompts with crisp-pixel post-processing.

Example:
  python training/scripts/evaluate_candidates.py \
    --candidates baseline=training/output/lora_real_v2 \
    --candidates v4=training/output/lora_real_v4 \
    --out training/output/eval_real_v4
"""

from __future__ import annotations

import argparse
import gc
import json
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw
from diffusers import StableDiffusionXLPipeline

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend" / "engine"))
from postprocess import finish_pixel_art  # noqa: E402

CHARACTER_SUFFIX = (
    "pixel art character sprite, single character, full body, centered, clean silhouette, "
    "16-bit SNES style, crisp pixels, detailed shading, game asset"
)
CHARACTER_NEGATIVE = (
    "multiple characters, group, crowded scene, landscape background, scenery, blurry, "
    "3d render, photo, anti-aliasing, text, watermark, UI, frame"
)
BACKGROUND_SUFFIX = (
    "pixel art game background, environment scenery, wide view, 16-bit SNES style, crisp pixels, "
    "detailed pixel-art landscape, no characters, no text, no UI"
)
BACKGROUND_NEGATIVE = (
    "character, person, creature, sprite sheet, blurry, 3d render, photo, anti-aliasing, "
    "text, watermark, logo, UI, frame, border"
)

PROMPTS = [
    ("wizard", "a fire wizard with a staff", 555, "character", (128, 128)),
    ("skeleton", "a skeleton warrior with a sword and shield", 556, "character", (128, 128)),
    ("catmage", "a cat mage wearing a wizard hat", 557, "character", (128, 128)),
    ("slime", "a cute blue slime monster with big eyes", 558, "character", (128, 128)),
    ("knight", "a knight in silver armor holding a sword", 559, "character", (128, 128)),
    ("chest", "a golden treasure chest with a glowing blue gem", 560, "character", (128, 128)),
    (
        "landscape",
        "epic fantasy landscape, magical forest clearing with a winding stone path, glowing fireflies, "
        "a castle on a distant hill, dramatic sunset sky",
        778,
        "background",
        (512, 288),
    ),
]


def discover_candidates(specs: list[str], include_checkpoints: bool = True) -> list[tuple[str, Path]]:
    candidates: list[tuple[str, Path]] = []
    for spec in specs:
        if "=" not in spec:
            raise SystemExit(f"Expected name=path, got {spec}")
        name, raw_path = spec.split("=", 1)
        path = Path(raw_path)
        if not path.is_absolute():
            path = ROOT / path
        if include_checkpoints:
            for step_dir in sorted(path.glob("step-*")):
                if (step_dir / "pytorch_lora_weights.safetensors").exists():
                    candidates.append((f"{name}:{step_dir.name.replace('step-', 's')}", step_dir))
        candidates.append((name, path))
    deduped: list[tuple[str, Path]] = []
    seen: set[Path] = set()
    for name, path in candidates:
        resolved = path.resolve()
        if resolved in seen:
            continue
        seen.add(resolved)
        if (resolved / "pytorch_lora_weights.safetensors").exists():
            deduped.append((name, resolved))
        else:
            print(f"[warn] skipping {name}: no pytorch_lora_weights.safetensors in {resolved}")
    return deduped


def sharpness_stats(image: Image.Image) -> dict[str, float]:
    rgb = np.asarray(image.convert("RGB"), dtype=np.float32)
    luma = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114
    dx = np.abs(np.diff(luma, axis=1))
    dy = np.abs(np.diff(luma, axis=0))
    grad = np.concatenate([dx.ravel(), dy.ravel()])
    colors = len(image.convert("RGB").getcolors(maxcolors=1_000_000) or [])
    return {
        "sharpness": round(float(grad.mean()), 2),
        "edge_density": round(float((grad > 24).mean()), 4),
        "colors": colors,
    }


def load_pipeline(base: str) -> StableDiffusionXLPipeline:
    pipe = StableDiffusionXLPipeline.from_pretrained(
        base,
        torch_dtype=torch.float16,
        variant="fp16",
        use_safetensors=True,
    )
    pipe.to("cuda")
    pipe.enable_vae_slicing()
    try:
        pipe.set_progress_bar_config(disable=True)
    except Exception:
        pass
    return pipe


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--candidates", action="append", required=True)
    parser.add_argument("--base-model", default="stabilityai/stable-diffusion-xl-base-1.0")
    parser.add_argument("--out", default=str(ROOT / "training" / "output" / "eval_real_v4"))
    parser.add_argument("--steps", type=int, default=20)
    parser.add_argument("--guidance", type=float, default=6.5)
    parser.add_argument("--no-base", action="store_true", help="Only evaluate LoRA candidates")
    parser.add_argument("--no-checkpoints", action="store_true", help="Do not auto-add step-* subfolders")
    args = parser.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    candidates = discover_candidates(args.candidates, include_checkpoints=not args.no_checkpoints)
    if not candidates:
        raise SystemExit("No candidate LoRA directories found.")

    results: dict[str, dict] = {}
    cell_w, cell_h, label_h = 168, 132, 20
    landscape_w = 336

    for name, lora_dir in candidates:
        print(f"=== {name}: {lora_dir}", flush=True)
        pipe = load_pipeline(args.base_model)
        if lora_dir.name != "base":
            pipe.load_lora_weights(str(lora_dir))
        candidate_dir = out / name.replace(":", "_")
        candidate_dir.mkdir(parents=True, exist_ok=True)
        results[name] = {}

        for key, prompt, seed, kind, (width, height) in PROMPTS:
            suffix = CHARACTER_SUFFIX if kind == "character" else BACKGROUND_SUFFIX
            negative = CHARACTER_NEGATIVE if kind == "character" else BACKGROUND_NEGATIVE
            generator = torch.Generator(device="cuda").manual_seed(seed)
            work_w, work_h = (1024, 1024) if kind == "character" else (1024, 576)
            with torch.inference_mode():
                raw = pipe(
                    prompt=f"{prompt}, {suffix}",
                    negative_prompt=negative,
                    width=work_w,
                    height=work_h,
                    num_inference_steps=args.steps,
                    guidance_scale=args.guidance,
                    generator=generator,
                ).images[0]
            image = finish_pixel_art(raw, width, height)
            image.save(candidate_dir / f"{key}.png")
            stats = sharpness_stats(image)
            results[name][key] = stats
            print(f"  {key:10s} sharpness={stats['sharpness']:.2f} edges={stats['edge_density']:.4f} colors={stats['colors']}", flush=True)

        del pipe
        gc.collect()
        torch.cuda.empty_cache()

    # Aggregate means over character prompts
    for name, per_prompt in results.items():
        char_keys = [p[0] for p in PROMPTS if p[3] == "character"]
        results[name]["_mean_character"] = {
            "sharpness": round(float(np.mean([per_prompt[k]["sharpness"] for k in char_keys])), 2),
            "edge_density": round(float(np.mean([per_prompt[k]["edge_density"] for k in char_keys])), 4),
            "colors": round(float(np.mean([per_prompt[k]["colors"] for k in char_keys])), 1),
        }

    (out / "metrics.json").write_text(json.dumps(results, indent=2), encoding="utf-8")

    # Contact sheet
    names = list(results.keys())
    sheet_w = sum((landscape_w if p[4][0] > p[4][1] else cell_w) for p in PROMPTS)
    sheet_h = len(names) * (cell_h + label_h) + 4
    sheet = Image.new("RGB", (sheet_w, sheet_h), (12, 18, 34))
    draw = ImageDraw.Draw(sheet)
    for row, name in enumerate(names):
        y = row * (cell_h + label_h) + 2
        x = 0
        for key, _prompt, _seed, _kind, (width, height) in PROMPTS:
            cell_w_actual = landscape_w if width > height else cell_w
            image = Image.open(out / name.replace(":", "_") / f"{key}.png").convert("RGB")
            if width > height:
                thumb = image.resize((cell_w_actual - 8, int((cell_w_actual - 8) * height / width)), Image.NEAREST)
                sheet.paste(thumb, (x + 4, y + 4))
            else:
                thumb = image.copy()
                thumb.thumbnail((cell_w - 8, cell_h - 4), Image.NEAREST)
                sheet.paste(thumb, (x + (cell_w - thumb.width) // 2, y + (cell_h - thumb.height) // 2))
            draw.text((x + 6, y + cell_h + 2), f"{name} · {key}", fill=(255, 224, 150))
            x += cell_w_actual
    sheet.save(out / "compare.png")
    print(f"Saved {out / 'compare.png'} and metrics.json")
    for name in names:
        agg = results[name]["_mean_character"]
        print(f"MEAN {name:24s} sharpness={agg['sharpness']:.2f} edges={agg['edge_density']:.4f} colors={agg['colors']}")


if __name__ == "__main__":
    main()
