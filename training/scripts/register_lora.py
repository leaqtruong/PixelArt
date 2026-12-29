"""Register a trained LoRA with the local engine by updating the project .env."""

from __future__ import annotations

import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--lora-dir", default=str(ROOT / "training" / "output" / "lora"))
    parser.add_argument("--scale", type=float, default=1.0)
    parser.add_argument("--env", default=str(ROOT / ".env"))
    args = parser.parse_args()

    lora_dir = Path(args.lora_dir).resolve()
    if not lora_dir.exists():
        raise SystemExit(f"LoRA directory not found: {lora_dir}")
    weights = list(lora_dir.glob("*.safetensors"))
    if not weights:
        raise SystemExit(f"No .safetensors in {lora_dir}")

    env_path = Path(args.env)
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    kept = [
        line
        for line in lines
        if not line.strip().startswith(("PX_LORA_REPO=", "PX_LORA_WEIGHT=", "PX_LORA_SCALE="))
    ]
    kept.extend(
        [
            "",
            "# Custom pixel-art LoRA trained locally",
            "PX_LORA_REPO=" + str(lora_dir).replace("\\", "/"),
            "PX_LORA_WEIGHT=",
            f"PX_LORA_SCALE={args.scale}",
        ]
    )
    env_path.write_text("\n".join(kept).strip() + "\n", encoding="utf-8")

    print(f"Registered {lora_dir} in {env_path}")
    print("Restart the engine (Build.exe or python backend/engine/server.py) to load it.")


if __name__ == "__main__":
    main()
