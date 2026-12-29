import os
from dataclasses import dataclass
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
except Exception:
    pass


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


def _bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    host: str = os.getenv("PX_HOST", "127.0.0.1")
    port: int = _int("PX_PORT", 8310)

    base_model: str = os.getenv("PX_BASE_MODEL", "stabilityai/stable-diffusion-xl-base-1.0")
    lora_repo: str = os.getenv("PX_LORA_REPO", "nerijs/pixel-art-xl")
    lora_weight: str = os.getenv("PX_LORA_WEIGHT", "pixel-art-xl.safetensors")
    lora_scale: float = _float("PX_LORA_SCALE", 1.2)
    lcm_repo: str = os.getenv("PX_LCM_REPO", "latent-consistency/lcm-lora-sdxl")
    use_lcm: bool = _bool("PX_USE_LCM", False)
    vae_repo: str = os.getenv("PX_VAE_REPO", "madebyollin/sdxl-vae-fp16-fix")
    use_vae_fix: bool = _bool("PX_USE_VAE_FIX", True)

    work_resolution: int = _int("PX_WORK_RESOLUTION", 1024)
    cpu_offload: bool = _bool("PX_CPU_OFFLOAD", False)
    preload: bool = _bool("PX_PRELOAD", False)
    hf_home: str = os.getenv("HF_HOME", "")
    models_dir: str = os.getenv(
        "PX_MODELS_DIR",
        str(Path(__file__).resolve().parents[2] / "data" / "models"),
    )


settings = Settings()
