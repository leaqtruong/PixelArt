"""Convert a Diffusers PEFT-format UNet LoRA into kohya-style keys.

This pipeline's loader (and the bundled pixel-art-xl / LCM LoRAs) use kohya keys:
  lora_unet_<module>.lora_down.weight
  lora_unet_<module>.lora_up.weight
  lora_unet_<module>.alpha
"""

from __future__ import annotations

import argparse
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--rank", type=int, default=32)
    args = parser.parse_args()

    source = load_file(args.input)
    converted: dict[str, torch.Tensor] = {}
    modules: set[str] = set()

    for key, tensor in source.items():
        if not key.startswith("unet."):
            continue
        if ".lora_A." not in key and ".lora_B." not in key:
            continue

        is_a = ".lora_A." in key
        base = key[len("unet:"):] if key.startswith("unet:") else key[len("unet."):]
        module = base.split(".lora_A.")[0].split(".lora_B.")[0]
        module = module.replace(".", "_")
        prefix = f"lora_unet_{module}"
        suffix = "lora_down" if is_a else "lora_up"
        converted[f"{prefix}.{suffix}.weight"] = tensor.detach().contiguous().clone()
        modules.add(prefix)

    if not converted:
        raise SystemExit("No PEFT LoRA keys found in the input file.")

    for module in modules:
        converted[f"{module}.alpha"] = torch.tensor(float(args.rank), dtype=torch.float32)

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    save_file(converted, str(output))
    print(f"Converted {len(modules)} modules, {len(converted)} tensors -> {output}")


if __name__ == "__main__":
    main()
