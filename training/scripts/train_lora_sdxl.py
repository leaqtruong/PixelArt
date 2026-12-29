"""Self-contained SDXL LoRA trainer for pixel-art styles on a 12 GB GPU.

Trains attention LoRA layers on the UNet only. VAE and both text encoders are
frozen; latents and prompt embeddings are cached (disk + RAM) first, so the
training loop holds just the UNet plus LoRA. Designed for a single CUDA device.

Supports resuming from an existing kohya-format LoRA directory, and saves its
output in the kohya format the bundled engine loads.

Example:
  python training/scripts/train_lora_sdxl.py --steps 1800 --resolution 512 --rank 32 \
    --resume training/output/lora_real_kohya --output training/output/lora_real_v2
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import re
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from peft import LoraConfig
from diffusers import DDPMScheduler, StableDiffusionXLPipeline
from safetensors.torch import save_file
from transformers import get_cosine_schedule_with_warmup

TARGET_MODULES = ["to_q", "to_k", "to_v", "to_out.0"]
LORA_KEY_RE = re.compile(r"^(?:unet\.)?(.+?)\.(lora_A|lora_B)(?:\.[^.]+)?\.weight$")


def parse_args() -> argparse.Namespace:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default=str(root / "dataset" / "train_real" / "10_style"))
    parser.add_argument("--output", default=str(root / "output" / "lora_real_v2"))
    parser.add_argument("--base-model", default="stabilityai/stable-diffusion-xl-base-1.0")
    parser.add_argument("--resolution", type=int, default=512)
    parser.add_argument("--rank", type=int, default=32)
    parser.add_argument("--alpha", type=int, default=32)
    parser.add_argument("--lr", type=float, default=5e-5)
    parser.add_argument("--steps", type=int, default=1800)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--grad-accum", type=int, default=1)
    parser.add_argument("--save-every", type=int, default=600)
    parser.add_argument("--max-images", type=int, default=0)
    parser.add_argument("--seed", type=int, default=43)
    parser.add_argument("--warmup", type=float, default=0.05)
    parser.add_argument("--log-every", type=int, default=20)
    parser.add_argument("--resume", default="", help="Existing kohya LoRA directory to continue training from")
    parser.add_argument("--cache", default="", help="Disk cache path for latents and prompt embeddings")
    parser.add_argument("--caption-suffix", default="", help="Text appended to every caption, e.g. sharpness cues")
    parser.add_argument("--reuse-latents", default="", help="Existing cache to take VAE latents from while re-encoding new captions")
    parser.add_argument("--extra-dataset", default="", help="Additional image/caption folder appended after --dataset")
    parser.add_argument("--extend-cache", default="", help="Existing cache covering the first N pairs; only new pairs are encoded")
    parser.add_argument("--min-snr-gamma", type=float, default=5.0, help="Min-SNR-gamma loss weighting (0 disables)")
    parser.add_argument("--noise-offset", type=float, default=0.0, help="Channel noise offset strength (e.g. 0.05)")
    parser.add_argument("--log-file", default="", help="Training log file (defaults to <output>/train.log)")
    return parser.parse_args()


def load_pairs(folder: Path, max_images: int, caption_suffix: str = "") -> list[tuple[Path, str]]:
    pairs = []
    suffix = caption_suffix.strip().strip(",").strip()
    for image_path in sorted(folder.glob("*.png")):
        caption_path = image_path.with_suffix(".txt")
        if not caption_path.exists():
            continue
        caption = caption_path.read_text(encoding="utf-8").strip()
        if caption:
            if suffix:
                caption = f"{caption}, {suffix}"
            pairs.append((image_path, caption))
        if max_images and len(pairs) >= max_images:
            break
    return pairs


def load_pixels(path: Path, resolution: int) -> torch.Tensor:
    image = Image.open(path).convert("RGB").resize((resolution, resolution), Image.NEAREST)
    array = np.asarray(image, dtype=np.float32) / 127.5 - 1.0
    return torch.from_numpy(array).permute(2, 0, 1).contiguous()


def encode_text_batch(pipe: StableDiffusionXLPipeline, captions: list[str], device: torch.device, dtype: torch.dtype):
    with torch.no_grad():
        with torch.autocast("cuda", dtype=dtype):
            output = pipe.encode_prompt(
                prompt=list(captions),
                device=device,
                num_images_per_prompt=1,
                do_classifier_free_guidance=False,
            )
    prompt_embeds, _negative, pooled, _negative_pooled = output
    return prompt_embeds.to("cpu", dtype=torch.float16), pooled.to("cpu", dtype=torch.float16)


def normalize_module(module: str) -> str:
    module = module.replace("base_model.model.", "")
    if module.startswith("unet."):
        module = module[len("unet."):]
    return module.replace(".", "_")


def save_lora(pipe: StableDiffusionXLPipeline, output_dir: Path, step: int, alpha: int) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    converted: dict[str, torch.Tensor] = {}
    modules: set[str] = set()

    for key, tensor in pipe.unet.state_dict().items():
        match = LORA_KEY_RE.match(key)
        if not match:
            continue
        module, kind = match.group(1), match.group(2)
        prefix = f"lora_unet_{normalize_module(module)}"
        suffix = "lora_down" if kind == "lora_A" else "lora_up"
        converted[f"{prefix}.{suffix}.weight"] = tensor.detach().to("cpu", dtype=torch.float16).contiguous().clone()
        modules.add(prefix)

    if not converted:
        raise RuntimeError("No LoRA keys found in the UNet; adapter injection failed.")

    for module in modules:
        converted[f"{module}.alpha"] = torch.tensor(float(alpha), dtype=torch.float32)

    save_file(converted, str(output_dir / "pytorch_lora_weights.safetensors"))
    meta = {
        "step": step,
        "saved_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "modules": len(modules),
        "lora_tensors": len(converted),
        "format": "kohya",
    }
    (output_dir / "training_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def main() -> None:
    args = parse_args()
    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.cuda.manual_seed_all(args.seed)

    device = torch.device("cuda")
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    dataset = Path(args.dataset)
    pairs = load_pairs(dataset, args.max_images, args.caption_suffix)
    extra_note = ""
    if args.extra_dataset:
        extra_pairs = load_pairs(Path(args.extra_dataset), 0, args.caption_suffix)
        if not extra_pairs:
            raise SystemExit(f"No image/caption pairs in extra dataset {args.extra_dataset}.")
        extra_note = f"Extra dataset: +{len(extra_pairs)} pairs from {args.extra_dataset}"
        pairs.extend(extra_pairs)
    if not pairs:
        raise SystemExit(f"No image/caption pairs in {dataset}. Run prepare_dataset.py first.")

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    log_path = Path(args.log_file) if args.log_file else output_dir / "train.log"

    def log(message: str) -> None:
        line = f"[{time.strftime('%H:%M:%S')}] {message}"
        print(line, flush=True)
        try:
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(line + "\n")
        except Exception:
            pass

    if extra_note:
        log(extra_note)
    log(f"Images: {len(pairs)} | resolution: {args.resolution} | rank: {args.rank} | steps: {args.steps}")
    log(f"Dtype: {dtype} | device: {torch.cuda.get_device_name(0)} | resume: {args.resume or 'none'}")
    log(f"Caption suffix: {args.caption_suffix or 'none'}")

    pipe = StableDiffusionXLPipeline.from_pretrained(
        args.base_model,
        torch_dtype=dtype,
        variant="fp16",
        use_safetensors=True,
    )
    pipe.to(device)
    pipe.unet.requires_grad_(False)
    pipe.vae.requires_grad_(False)
    pipe.text_encoder.requires_grad_(False)
    pipe.text_encoder_2.requires_grad_(False)
    pipe.vae.eval()

    if args.resume:
        pipe.load_lora_weights(args.resume, adapter_name="pixel")
        for name, parameter in pipe.unet.named_parameters():
            parameter.requires_grad = "lora_" in name
        log(f"Resumed adapter weights from {args.resume}")
    else:
        lora_config = LoraConfig(
            r=args.rank,
            lora_alpha=args.alpha,
            init_lora_weights="gaussian",
            target_modules=TARGET_MODULES,
            lora_dropout=0.0,
        )
        pipe.unet.add_adapter(lora_config)

    pipe.unet.enable_gradient_checkpointing()
    pipe.unet.train()

    trainable = [parameter for name, parameter in pipe.unet.named_parameters() if "lora_" in name and parameter.requires_grad]
    if not trainable:
        raise SystemExit("No trainable LoRA parameters found.")
    log(f"Trainable LoRA parameters: {sum(p.numel() for p in trainable):,}")

    scheduler = DDPMScheduler.from_pretrained(args.base_model, subfolder="scheduler")
    scheduler.set_timesteps(1000)

    # Cache VAE latents and text embeddings (disk-backed) before freeing encoders.
    captions_hash = hashlib.sha1("\n".join(caption for _, caption in pairs).encode("utf-8")).hexdigest()[:10]
    cache_path = (
        Path(args.cache)
        if args.cache
        else output_dir.parent / f"cache_{len(pairs)}_{args.resolution}_{captions_hash}.pt"
    )
    latents_cache = embeds_cache = pooled_cache = None
    if cache_path.exists():
        try:
            cached = torch.load(cache_path, map_location="cpu", weights_only=False)
            cached_hash = cached.get("captions_hash")
            if len(cached.get("latents", [])) == len(pairs) and cached_hash in (None, captions_hash):
                latents_cache = cached["latents"]
                embeds_cache = cached["embeds"]
                pooled_cache = cached["pooled"]
                log(f"Loaded cached latents/embeddings from {cache_path}")
        except Exception as error:
            log(f"Cache unreadable ({error}); rebuilding")

    pipe.vae.enable_slicing()

    if latents_cache is None and args.extend_cache:
        extend_path = Path(args.extend_cache)
        if extend_path.exists():
            try:
                old = torch.load(extend_path, map_location="cpu", weights_only=False)
                old_count = len(old.get("latents", []))
                old_hash = old.get("captions_hash")
                if 0 < old_count < len(pairs):
                    prefix_hash = hashlib.sha1(
                        "\n".join(caption for _, caption in pairs[:old_count]).encode("utf-8")
                    ).hexdigest()[:10]
                    if prefix_hash == old_hash:
                        latents_cache = old["latents"]
                        embeds_cache = old["embeds"]
                        pooled_cache = old["pooled"]
                        log(
                            f"Extending cache {extend_path}: reusing {old_count} latents/embeds, "
                            f"caching {len(pairs) - old_count} new pairs"
                        )
                    else:
                        log(f"Extend-cache prefix hash mismatch ({prefix_hash} != {old_hash}); encoding all pairs")
                else:
                    log("Extend-cache size mismatch; encoding all pairs")
            except Exception as error:
                log(f"Could not read extend-cache ({error}); encoding all pairs")

    if latents_cache is None and args.reuse_latents:
        reuse_path = Path(args.reuse_latents)
        if reuse_path.exists():
            try:
                reused = torch.load(reuse_path, map_location="cpu", weights_only=False)
                if len(reused.get("latents", [])) == len(pairs):
                    latents_cache = reused["latents"]
                    log(f"Reused {len(latents_cache)} cached latents from {reuse_path}; re-encoding captions")
                else:
                    log(f"Latent cache size mismatch in {reuse_path}; encoding latents instead")
            except Exception as error:
                log(f"Could not reuse latents from {reuse_path} ({error}); encoding latents instead")

    latent_start = 0 if latents_cache is None else len(latents_cache)
    if latent_start < len(pairs):
        log(f"Caching VAE latents from index {latent_start}...")
        latent_list: list[torch.Tensor] = []
        for start in range(latent_start, len(pairs), 4):
            batch_paths = [image_path for image_path, _ in pairs[start:start + 4]]
            pixels = torch.stack([load_pixels(path, args.resolution) for path in batch_paths]).to(device, dtype=dtype)
            with torch.no_grad(), torch.autocast("cuda", dtype=dtype):
                latents = pipe.vae.encode(pixels).latent_dist.sample() * pipe.vae.config.scaling_factor
            latent_list.extend(latents.to("cpu", dtype=torch.float16))
            log(f"  latents {min(start + 4, len(pairs))}/{len(pairs)}")
        new_latents = torch.stack(latent_list)
        latents_cache = new_latents if latents_cache is None else torch.cat([latents_cache, new_latents], dim=0)

    embed_start = 0 if embeds_cache is None else len(embeds_cache)
    if embeds_cache is None or pooled_cache is None or embed_start < len(pairs):
        log(f"Caching text embeddings from index {embed_start}...")
        embed_list: list[torch.Tensor] = []
        pooled_list: list[torch.Tensor] = []
        for start in range(embed_start, len(pairs), 16):
            batch_captions = [caption for _, caption in pairs[start:start + 16]]
            embeds, pooled = encode_text_batch(pipe, batch_captions, device, dtype)
            embed_list.append(embeds)
            pooled_list.append(pooled)
            log(f"  text {min(start + 16, len(pairs))}/{len(pairs)}")
        new_embeds = torch.cat(embed_list, dim=0)
        new_pooled = torch.cat(pooled_list, dim=0)
        embeds_cache = new_embeds if embeds_cache is None else torch.cat([embeds_cache, new_embeds], dim=0)
        pooled_cache = new_pooled if pooled_cache is None else torch.cat([pooled_cache, new_pooled], dim=0)

    if latents_cache is not None and embeds_cache is not None and not cache_path.exists():
        try:
            torch.save(
                {
                    "latents": latents_cache,
                    "embeds": embeds_cache,
                    "pooled": pooled_cache,
                    "captions_hash": captions_hash,
                },
                cache_path,
            )
            log(f"Saved embedding cache to {cache_path}")
        except Exception as error:
            log(f"Could not save cache: {error}")

    pipe.vae.to("cpu")
    pipe.text_encoder.to("cpu")
    pipe.text_encoder_2.to("cpu")
    torch.cuda.empty_cache()

    optimizer = torch.optim.AdamW(trainable, lr=args.lr, betas=(0.9, 0.999), weight_decay=0.01, eps=1e-8)
    updates = max(1, math.ceil(args.steps / args.grad_accum))
    warmup = max(1, int(updates * args.warmup))
    lr_scheduler = get_cosine_schedule_with_warmup(optimizer, num_warmup_steps=warmup, num_training_steps=updates)

    time_ids = torch.tensor(
        [[args.resolution, args.resolution, 0, 0, args.resolution, args.resolution]],
        dtype=dtype,
        device=device,
    )

    alphas_cumprod = scheduler.alphas_cumprod.to(device=device, dtype=torch.float32)
    loss_history: list[float] = []
    started = time.time()
    optimizer.zero_grad(set_to_none=True)
    log(
        f"Training started. min_snr_gamma={args.min_snr_gamma} noise_offset={args.noise_offset} "
        f"latent_cache={tuple(latents_cache.shape)} text_cache={tuple(embeds_cache.shape)}"
    )

    for step in range(1, args.steps + 1):
        indices = [random.randrange(len(pairs)) for _ in range(args.batch_size)]
        latents = latents_cache[indices].to(device, dtype=dtype)
        embeds = embeds_cache[indices].to(device, dtype=dtype)
        pooled = pooled_cache[indices].to(device, dtype=dtype)
        batch_time_ids = time_ids.repeat(len(indices), 1)

        noise = torch.randn_like(latents)
        if args.noise_offset > 0:
            channel_offset = torch.randn(
                (latents.shape[0], latents.shape[1], 1, 1), device=device, dtype=dtype
            )
            noise = noise + args.noise_offset * channel_offset
        timesteps = torch.randint(
            0,
            scheduler.config.num_train_timesteps,
            (latents.shape[0],),
            device=device,
            dtype=torch.long,
        )
        noisy = scheduler.add_noise(latents, noise, timesteps)

        with torch.autocast("cuda", dtype=dtype):
            prediction = pipe.unet(
                noisy,
                timesteps,
                encoder_hidden_states=embeds,
                added_cond_kwargs={"text_embeds": pooled, "time_ids": batch_time_ids},
            ).sample
            per_sample = F.mse_loss(prediction.float(), noise.float(), reduction="none").mean(dim=[1, 2, 3])
            if args.min_snr_gamma > 0:
                alpha_prod = alphas_cumprod[timesteps].clamp(min=1e-4, max=1.0 - 1e-4)
                snr = alpha_prod / (1.0 - alpha_prod)
                weights = torch.clamp(snr, max=args.min_snr_gamma) / snr
                loss = (per_sample * weights).mean()
            else:
                loss = per_sample.mean()

        (loss / args.grad_accum).backward()
        loss_history.append(float(loss.detach().cpu()))

        if step % args.grad_accum == 0:
            torch.nn.utils.clip_grad_norm_(trainable, 1.0)
            optimizer.step()
            lr_scheduler.step()
            optimizer.zero_grad(set_to_none=True)

        if step % args.log_every == 0:
            recent = sum(loss_history[-args.log_every:]) / min(args.log_every, len(loss_history))
            elapsed = time.time() - started
            log(
                f"step {step}/{args.steps} | loss {loss.item():.4f} | avg {recent:.4f} | "
                f"lr {lr_scheduler.get_last_lr()[0]:.2e} | {elapsed:.0f}s"
            )

        if args.save_every and step % args.save_every == 0 and step < args.steps:
            save_lora(pipe, output_dir / f"step-{step:05d}", step, args.alpha)
            log(f"  saved checkpoint at step {step}")

    meta = save_lora(pipe, output_dir, args.steps, args.alpha)
    summary = {
        "images": len(pairs),
        "resolution": args.resolution,
        "rank": args.rank,
        "alpha": args.alpha,
        "steps": args.steps,
        "batch_size": args.batch_size,
        "grad_accum": args.grad_accum,
        "lr": args.lr,
        "caption_suffix": args.caption_suffix or None,
        "captions_hash": captions_hash,
        "extra_dataset": args.extra_dataset or None,
        "min_snr_gamma": args.min_snr_gamma,
        "noise_offset": args.noise_offset,
        "resumed_from": args.resume or None,
        "final_loss": loss_history[-1] if loss_history else None,
        "mean_loss_last_50": float(np.mean(loss_history[-50:])) if loss_history else None,
        "lora": meta,
        "output": str(output_dir),
    }
    (output_dir / "training_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    log(f"Done. LoRA in {output_dir}")
    log("Next: python training/scripts/register_lora.py --lora-dir " + str(output_dir))


if __name__ == "__main__":
    main()
