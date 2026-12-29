"""Generate a bootstrap pixel-art dataset through the local studio API.

The images come from the local SDXL pixel-art model, already palette-locked and
background-cleaned by the studio. Use your own art instead for a genuinely new
style; this bootstrap set is mainly for validating the training pipeline.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import time
from pathlib import Path

import requests
from PIL import Image
import numpy as np

STYLE_SUFFIX = "pixel art game sprite, 16-bit SNES RPG, bold black outline, limited color palette"


def post_json(url: str, payload: dict) -> dict:
    response = requests.post(url, json=payload, timeout=60)
    response.raise_for_status()
    return response.json()


def get_json(url: str) -> dict:
    response = requests.get(url, timeout=60)
    response.raise_for_status()
    return response.json()


def wait_for_job(api: str, job_id: str, timeout: int = 300) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        job = get_json(f"{api}/api/jobs/{job_id}")
        if job.get("status") in {"completed", "failed"}:
            return job
        time.sleep(1.0)
    raise TimeoutError(f"Job {job_id} did not finish.")


def alpha_coverage(image: Image.Image) -> float:
    if image.mode != "RGBA":
        return 1.0
    alpha = np.asarray(image.getchannel("A"))
    return float((alpha > 12).mean())


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://127.0.0.1:4310")
    parser.add_argument("--prompts", default=str(Path(__file__).resolve().parents[1] / "prompts" / "style_prompts.txt"))
    parser.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "dataset" / "raw"))
    parser.add_argument("--count", type=int, default=120)
    parser.add_argument("--size", type=int, default=128)
    parser.add_argument("--palette", default="sweetie16")
    parser.add_argument("--steps", type=int, default=8)
    parser.add_argument("--scale", type=float, default=1.2)
    parser.add_argument("--seed", type=int, default=20261207)
    parser.add_argument("--max-attempts", type=int, default=None)
    args = parser.parse_args()

    api = args.api.rstrip("/")
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    prompts = [
        line.strip()
        for line in Path(args.prompts).read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    if not prompts:
        raise SystemExit("No prompts found.")

    health = get_json(f"{api}/api/health")
    if not health.get("providers", {}).get("local"):
        raise SystemExit("The local provider is not available. Start Build.exe or the engine first.")

    manifest = []
    seen = set()
    saved = 0
    attempts = 0
    max_attempts = args.max_attempts or args.count * 4
    started = time.time()

    while saved < args.count and attempts < max_attempts:
        prompt = prompts[attempts % len(prompts)]
        seed = args.seed + attempts * 7919
        attempts += 1
        caption = f"{prompt}, {STYLE_SUFFIX}"
        print(f"[{saved + 1}/{args.count}] {prompt} (seed {seed})", flush=True)

        try:
            submitted = post_json(
                f"{api}/api/generate",
                {
                    "provider": "local",
                    "prompt": prompt,
                    "size": args.size,
                    "palette": args.palette,
                    "transparent": True,
                    "count": 1,
                    "steps": args.steps,
                    "guidance": 1.5,
                    "loraScale": args.scale,
                    "seed": seed,
                },
            )
            job = wait_for_job(api, submitted["jobId"])
            if job.get("status") != "completed" or not job.get("images"):
                print(f"  skipped: {job.get('error', {}).get('message', job.get('status'))}", flush=True)
                continue

            url = job["images"][0]["url"]
            data = requests.get(f"{api}{url}", timeout=60).content
            digest = hashlib.sha256(data).hexdigest()
            if digest in seen:
                print("  skipped duplicate", flush=True)
                continue
            seen.add(digest)

            image = Image.open(io.BytesIO(data)).convert("RGBA")
            coverage = alpha_coverage(image)
            if coverage < 0.03:
                print("  skipped empty image", flush=True)
                continue

            name = f"img_{saved:04d}"
            (out_dir / f"{name}.png").write_bytes(data)
            (out_dir / f"{name}.txt").write_text(caption + "\n", encoding="utf-8")
            manifest.append(
                {
                    "file": f"{name}.png",
                    "caption": caption,
                    "prompt": prompt,
                    "seed": seed,
                    "coverage": round(coverage, 4),
                }
            )
            saved += 1
        except Exception as error:  # noqa: BLE001 - keep the batch alive
            print(f"  error: {error}", flush=True)
            time.sleep(2)

    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nSaved {saved} images to {out_dir} in {time.time() - started:.0f}s.", flush=True)


if __name__ == "__main__":
    main()
