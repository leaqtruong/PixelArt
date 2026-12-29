import base64
import io
import os
import sys
from typing import List, Optional

import torch
import uvicorn
from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from config import settings
from pipeline import engine

app = FastAPI(title="PixelForge engine", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1)
    negative_prompt: str = ""
    width: int = 64
    height: int = 64
    steps: int = 20
    guidance: float = 6.5
    seed: Optional[int] = None
    num_images: int = 1
    lora_scale: Optional[float] = None
    style_lora_scale: Optional[float] = None
    extra_lora_scale: float = 0.8
    mode: str = "character"
    checkpoint_file: Optional[str] = None
    lora_file: Optional[str] = None
    quality: str = "fast"


class LoadRequest(BaseModel):
    checkpoint_file: Optional[str] = None
    lora_file: Optional[str] = None


class GenerateResponse(BaseModel):
    images: List[dict]
    meta: dict


def _clamp(value: int, low: int, high: int) -> int:
    return max(low, min(high, int(value)))


@app.get("/health")
def health():
    gpu = None
    if torch.cuda.is_available():
        try:
            gpu = torch.cuda.get_device_name(0)
        except Exception:
            gpu = "CUDA device"
    return {
        "ok": True,
        "device": engine.device,
        "gpu": gpu,
        "model": settings.base_model,
        "checkpoint": engine.checkpoint_name,
        "lora": settings.lora_repo,
        "extra_lora": engine.extra_lora_name,
        "lcm": settings.use_lcm,
        "loaded": engine.loaded,
        "work_resolution": settings.work_resolution,
        "models_dir": settings.models_dir,
    }


@app.post("/generate", response_model=GenerateResponse)
def generate(request: GenerateRequest):
    width = _clamp(request.width, 16, 512)
    height = _clamp(request.height, 16, 512)
    steps = _clamp(request.steps, 1, 60)
    num_images = _clamp(request.num_images, 1, 4)

    style_scale = request.style_lora_scale
    if style_scale is None:
        style_scale = request.lora_scale

    try:
        images, meta = engine.generate(
            prompt=request.prompt.strip(),
            negative_prompt=request.negative_prompt.strip(),
            width=width,
            height=height,
            steps=steps,
            guidance=float(request.guidance),
            seed=request.seed,
            num_images=num_images,
            style_lora_scale=style_scale,
            extra_lora_scale=float(request.extra_lora_scale),
            mode=request.mode,
            checkpoint_file=request.checkpoint_file,
            lora_file=request.lora_file,
        )
    except (FileNotFoundError, ValueError) as error:
        raise HTTPException(400, str(error)) from error
    except torch.cuda.OutOfMemoryError as error:
        engine.unload()
        raise HTTPException(507, f"CUDA out of memory: {error}") from error
    except Exception as error:
        raise HTTPException(500, f"Generation failed: {error}") from error

    payload = []
    for image in images:
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        payload.append(
            {
                "base64": base64.b64encode(buffer.getvalue()).decode("ascii"),
                "width": image.width,
                "height": image.height,
            }
        )
    return {"images": payload, "meta": meta}


@app.post("/load")
def load_model(request: Optional[LoadRequest] = Body(default=None)):
    try:
        engine.load(
            checkpoint_file=request.checkpoint_file if request else None,
            lora_file=request.lora_file if request else None,
        )
    except (FileNotFoundError, ValueError) as error:
        raise HTTPException(400, str(error)) from error
    except Exception as error:
        raise HTTPException(500, f"Failed to load model: {error}") from error
    return {"ok": True, "loaded": engine.loaded, "checkpoint": engine.checkpoint_name, "extra_lora": engine.extra_lora_name}


@app.post("/unload")
def unload_model():
    engine.unload()
    return {"ok": True, "loaded": engine.loaded}


def main() -> None:
    if "--preload" in sys.argv or settings.preload:
        engine.load()

    uvicorn.run(app, host=settings.host, port=int(os.getenv("PX_PORT", str(settings.port))), log_level="info")


if __name__ == "__main__":
    main()
