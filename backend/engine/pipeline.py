import gc
import threading
from pathlib import Path
from typing import Optional

import torch
from diffusers import AutoencoderKL, LCMScheduler, StableDiffusionXLPipeline

from config import settings
from postprocess import finish_pixel_art


class PixelEngine:
    def __init__(self) -> None:
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.dtype = torch.float16 if self.device == "cuda" else torch.float32
        self._pipe: Optional[StableDiffusionXLPipeline] = None
        self._lock = threading.RLock()
        self._checkpoint_file: Optional[Path] = None
        self._extra_lora_file: Optional[Path] = None
        self._has_lcm = False
        self._has_pixel = False

    @property
    def loaded(self) -> bool:
        return self._pipe is not None

    @property
    def checkpoint_name(self) -> str:
        return self._checkpoint_file.name if self._checkpoint_file else settings.base_model

    @property
    def extra_lora_name(self) -> Optional[str]:
        return self._extra_lora_file.name if self._extra_lora_file else None

    def _resolve_model_file(self, relative: Optional[str]) -> Optional[Path]:
        if not relative:
            return None
        root = Path(settings.models_dir).resolve()
        candidate = (root / relative).resolve()
        if candidate != root and root not in candidate.parents:
            raise ValueError(f"Refusing to load a file outside the models folder: {relative}")
        if not candidate.is_file():
            raise FileNotFoundError(f"Model file not found: {relative}")
        return candidate

    def _create_pipe(self, checkpoint: Optional[Path]) -> StableDiffusionXLPipeline:
        if checkpoint is None:
            load_kwargs = {"torch_dtype": self.dtype, "use_safetensors": True}
            if self.device == "cuda":
                load_kwargs["variant"] = "fp16"
            if settings.use_vae_fix:
                try:
                    load_kwargs["vae"] = AutoencoderKL.from_pretrained(
                        settings.vae_repo,
                        torch_dtype=self.dtype,
                        use_safetensors=True,
                    )
                except Exception:
                    pass
            return StableDiffusionXLPipeline.from_pretrained(settings.base_model, **load_kwargs)

        single_kwargs = {
            "torch_dtype": self.dtype,
            "use_safetensors": True,
            "config": settings.base_model,
        }
        if settings.use_vae_fix:
            try:
                single_kwargs["vae"] = AutoencoderKL.from_pretrained(
                    settings.vae_repo,
                    torch_dtype=self.dtype,
                    use_safetensors=True,
                )
            except Exception:
                pass

        try:
            return StableDiffusionXLPipeline.from_single_file(str(checkpoint), **single_kwargs)
        except TypeError:
            single_kwargs.pop("vae", None)
            return StableDiffusionXLPipeline.from_single_file(str(checkpoint), **single_kwargs)
        except Exception:
            fallback = {"torch_dtype": self.dtype, "use_safetensors": True}
            try:
                return StableDiffusionXLPipeline.from_single_file(str(checkpoint), **fallback)
            except Exception as error:
                raise RuntimeError(f"Could not load checkpoint {checkpoint.name}: {error}") from error

    def _attach_base_adapters(self, pipe: StableDiffusionXLPipeline) -> None:
        self._has_lcm = False
        self._has_pixel = False

        if settings.use_lcm:
            try:
                pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
                pipe.load_lora_weights(settings.lcm_repo, adapter_name="lcm")
                self._has_lcm = True
            except Exception:
                self._has_lcm = False

        if settings.lora_repo:
            try:
                lora_kwargs = {"adapter_name": "pixel"}
                if settings.lora_weight:
                    lora_kwargs["weight_name"] = settings.lora_weight
                pipe.load_lora_weights(settings.lora_repo, **lora_kwargs)
                self._has_pixel = True
            except Exception:
                self._has_pixel = False

    def _offload(self, pipe: StableDiffusionXLPipeline) -> None:
        if settings.cpu_offload and self.device == "cuda":
            pipe.enable_model_cpu_offload()
        else:
            pipe.to(self.device)

        try:
            pipe.enable_vae_slicing()
        except Exception:
            pass
        try:
            pipe.set_progress_bar_config(disable=True)
        except Exception:
            pass

    def _set_extra_lora(self, lora: Optional[Path]) -> None:
        if self._pipe is None:
            return

        if self._extra_lora_file is not None:
            try:
                self._pipe.delete_adapters("extra")
            except Exception:
                pass
            self._extra_lora_file = None

        if lora is None:
            return

        self._pipe.load_lora_weights(str(lora), adapter_name="extra")
        self._extra_lora_file = lora

    def load(self, checkpoint_file: Optional[str] = None, lora_file: Optional[str] = None) -> None:
        with self._lock:
            checkpoint = self._resolve_model_file(checkpoint_file)
            lora = self._resolve_model_file(lora_file)

            if self._pipe is None or self._checkpoint_file != checkpoint:
                self._release_pipe()
                pipe = self._create_pipe(checkpoint)
                self._attach_base_adapters(pipe)
                self._checkpoint_file = checkpoint
                self._offload(pipe)
                self._pipe = pipe
                if lora is not None:
                    self._set_extra_lora(lora)
            elif lora != self._extra_lora_file:
                self._set_extra_lora(lora)

    def _release_pipe(self) -> None:
        self._pipe = None
        self._checkpoint_file = None
        self._extra_lora_file = None
        self._has_lcm = False
        self._has_pixel = False
        gc.collect()
        if self.device == "cuda":
            torch.cuda.empty_cache()

    def unload(self) -> None:
        with self._lock:
            self._release_pipe()

    def _work_size(self, width: int, height: int) -> tuple[int, int]:
        target = settings.work_resolution
        scale = target / max(width, height)
        work_w = int(round(width * scale / 64.0) * 64)
        work_h = int(round(height * scale / 64.0) * 64)
        work_w = max(512, min(target, work_w))
        work_h = max(512, min(target, work_h))
        return work_w, work_h

    def _apply_weights(self, style_scale: Optional[float], extra_scale: float) -> None:
        if self._pipe is None:
            return

        adapters: list[str] = []
        weights: list[float] = []

        if self._has_lcm:
            adapters.append("lcm")
            weights.append(1.0)

        if self._has_pixel:
            scale = float(settings.lora_scale if style_scale is None else style_scale)
            adapters.append("pixel")
            weights.append(max(0.0, scale))

        if self._extra_lora_file is not None:
            adapters.append("extra")
            weights.append(max(0.0, float(extra_scale)))

        try:
            if adapters:
                self._pipe.set_adapters(adapters, adapter_weights=weights)
            else:
                self._pipe.unload_lora_weights()
        except Exception:
            pass

    def generate(
        self,
        prompt: str,
        negative_prompt: str,
        width: int,
        height: int,
        steps: int,
        guidance: float,
        seed: Optional[int],
        num_images: int,
        style_lora_scale: Optional[float] = None,
        extra_lora_scale: float = 0.8,
        mode: str = "character",
        checkpoint_file: Optional[str] = None,
        lora_file: Optional[str] = None,
    ):
        with self._lock:
            self.load(checkpoint_file=checkpoint_file, lora_file=lora_file)
            work_w, work_h = self._work_size(width, height)

            generator = None
            if seed is not None:
                generator = torch.Generator(device=self.device).manual_seed(int(seed))

            with torch.inference_mode():
                if self._pipe is None:
                    raise RuntimeError("Pipeline failed to load.")
                self._apply_weights(style_lora_scale, extra_lora_scale)
                result = self._pipe(
                    prompt=prompt,
                    negative_prompt=negative_prompt or None,
                    width=work_w,
                    height=work_h,
                    num_inference_steps=max(1, int(steps)),
                    guidance_scale=float(guidance),
                    generator=generator,
                    num_images_per_prompt=max(1, int(num_images)),
                )

            style_scale = float(settings.lora_scale if style_lora_scale is None else style_lora_scale)
            images = [finish_pixel_art(image, width, height) for image in result.images]
            meta = {
                "provider": "local",
                "model": self.checkpoint_name,
                "checkpoint": str(self._checkpoint_file) if self._checkpoint_file else settings.base_model,
                "lora": self.extra_lora_name or settings.lora_repo,
                "extra_lora": str(self._extra_lora_file) if self._extra_lora_file else None,
                "extra_lora_scale": float(extra_lora_scale),
                "style_lora": settings.lora_repo,
                "style_lora_scale": style_scale,
                "lcm": self._has_lcm,
                "mode": mode,
                "work_size": [work_w, work_h],
                "steps": int(steps),
                "guidance": float(guidance),
                "seed": seed,
                "device": self.device,
            }
            return images, meta


engine = PixelEngine()
