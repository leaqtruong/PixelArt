"""Turn raw CC0 sprites into a 512px training folder for SDXL LoRA."""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

from PIL import Image


def square_canvas(image: Image.Image) -> Image.Image:
    image = image.convert("RGBA")
    width, height = image.size
    side = max(width, height)
    canvas = Image.new("RGBA", (side, side), (255, 255, 255, 0))
    canvas.alpha_composite(image, ((side - width) // 2, (side - height) // 2))
    return canvas


def square_cover(image: Image.Image) -> Image.Image:
    """Centre-crop full-frame backgrounds to a square instead of letterboxing them."""
    image = image.convert("RGBA")
    width, height = image.size
    side = min(width, height)
    left = (width - side) // 2
    top = (height - side) // 2
    return image.crop((left, top, left + side, top + side))


def load_categories(raw_folders: list[Path]) -> dict[str, str]:
    categories: dict[str, str] = {}
    for folder in raw_folders:
        manifest = folder / "manifest.json"
        if not manifest.exists():
            continue
        try:
            entries = json.loads(manifest.read_text(encoding="utf-8"))
        except Exception:
            continue
        for entry in entries:
            if isinstance(entry, dict) and entry.get("file"):
                categories[entry["file"]] = entry.get("category", "sprite")
    return categories


def main() -> None:
    parser = argparse.ArgumentParser()
    default_raw = Path(__file__).resolve().parents[1] / "dataset" / "real_expanded"
    parser.add_argument("--raw", nargs="+", default=[str(default_raw)])
    parser.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "dataset" / "train_expanded" / "10_style"))
    parser.add_argument("--resolution", type=int, default=512)
    args = parser.parse_args()

    raw_folders = [Path(folder) for folder in args.raw]
    categories = load_categories(raw_folders)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for stale in out.glob("*.png"):
        stale.unlink()
    for stale in out.glob("*.txt"):
        stale.unlink()

    pairs = []
    for folder in raw_folders:
        pairs.extend(sorted(folder.glob("*.png")))
    if not pairs:
        raise SystemExit(f"No images found in {args.raw}")

    counts: Counter[str] = Counter()
    for image_path in pairs:
        caption_path = image_path.with_suffix(".txt")
        if not caption_path.exists():
            continue
        raw = Image.open(image_path)
        category = categories.get(image_path.name, "sprite")
        if category == "background":
            image = square_cover(raw)
        else:
            image = square_canvas(raw)
        image = image.resize((args.resolution, args.resolution), Image.NEAREST)
        background = Image.new("RGBA", image.size, (255, 255, 255, 255))
        background.alpha_composite(image)
        background.convert("RGB").save(out / image_path.name, "PNG")
        (out / caption_path.name).write_text(caption_path.read_text(encoding="utf-8"), encoding="utf-8")
        counts[category] += 1

    info = {
        "images": sum(counts.values()),
        "resolution": args.resolution,
        "sources": [str(folder) for folder in raw_folders],
        "categories": dict(counts),
        "folder": str(out),
    }
    (out.parent / "dataset_info.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    print(f"Prepared {sum(counts.values())} images at {args.resolution}px in {out}")
    for category, count in sorted(counts.items()):
        print(f"  {count:5d}  {category}")


if __name__ == "__main__":
    main()
