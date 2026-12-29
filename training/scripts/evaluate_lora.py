"""Generate a base-vs-LoRA comparison grid."""

from __future__ import annotations

import argparse
import gc
from pathlib import Path

import torch
from PIL import Image
from diffusers import StableDiffusionXLPipeline

PROMPTS = [
    "a fire wizard with a staff, pixel art game sprite",
    "a blue slime monster with big eyes, pixel art game sprite",
    "a golden treasure chest, pixel art game sprite",
    "a mossy rock on a grass tile, pixel art game sprite",
]


def generate(pipe: StableDiffusionXLPipeline, prompt: str, seed: int, steps: int, size: int, guidance: float) -> Image.Image:
    generator = torch.Generator(device="cuda").manual_seed(seed)
    result = pipe(
        prompt=prompt,
        negative_prompt="blurry, 3d render, photo",
        width=size,
        height=size,
        num_inference_steps=steps,
        guidance_scale=guidance,
        generator=generator,
    ).images[0]
    return result.convert("RGBA").resize((128, 128), Image.NEAREST)


def load_pipeline(base: str) -> StableDiffusionXLPipeline:
    pipe = StableDiffusionXLPipeline.from_pretrained(
        base,
        torch_dtype=torch.float16,
        variant="fp16",
        use_safetensors=True,
    )
    pipe.to("cuda")
    pipe.enable_vae_slicing()
    return pipe


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--lora-dir", default=str(root / "output" / "lora"))
    parser.add_argument("--base-model", default="stabilityai/stable-diffusion-xl-base-1.0")
    parser.add_argument("--out", default=str(root / "output" / "eval"))
    parser.add_argument("--steps", type=int, default=20)
    parser.add_argument("--size", type=int, default=1024)
    parser.add_argument("--guidance", type=float, default=6.5)
    parser.add_argument("--seed", type=int, default=1234)
    args = parser.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    base_images = []
    pipe = load_pipeline(args.base_model)
    for index, prompt in enumerate(PROMPTS):
        image = generate(pipe, prompt, args.seed + index, args.steps, args.size, args.guidance)
        image.save(out / f"base_{index}.png")
        base_images.append(image)
    del pipe
    gc.collect()
    torch.cuda.empty_cache()

    lora_images = []
    pipe = load_pipeline(args.base_model)
    pipe.load_lora_weights(args.lora_dir)
    for index, prompt in enumerate(PROMPTS):
        image = generate(pipe, prompt, args.seed + index, args.steps, args.size, args.guidance)
        image.save(out / f"lora_{index}.png")
        lora_images.append(image)

    grid = Image.new("RGB", (128 * len(PROMPTS), 128 * 2), (20, 20, 20))
    for index, (base, lora) in enumerate(zip(base_images, lora_images)):
        grid.paste(base.convert("RGB"), (index * 128, 0))
        grid.paste(lora.convert("RGB"), (index * 128, 128))
    grid = grid.resize((grid.width * 2, grid.height * 2), Image.NEAREST)
    grid.save(out / "compare.png")
    print(f"Saved comparison to {out / 'compare.png'} (top: base, bottom: LoRA)")


if __name__ == "__main__":
    main()
