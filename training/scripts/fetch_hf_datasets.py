"""Fetch clean, permissively licensed pixel-art sprites from Hugging Face.

Sources:
  Angais/pixel-art-atlas-1.4m  (CC0-1.0)  16x16 captioned sprites
  azygod/pixelart-172k         (MIT)      32x32 captioned icons

The images are saved at native resolution with a `.txt` caption. Run
prepare_dataset.py afterward to upscale them to the SDXL training resolution.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from datasets import load_dataset
from PIL import Image

STYLE_SUFFIX = "pixel art game sprite, 16-bit style, clean pixel grid, bold outline"

CHARACTER_WORDS = {
    "knight", "wizard", "warrior", "mage", "slime", "dragon", "monster", "robot",
    "goblin", "orc", "elf", "dwarf", "skeleton", "zombie", "vampire", "pirate",
    "ninja", "samurai", "king", "queen", "princess", "prince", "witch", "demon",
    "angel", "ghost", "beast", "creature", "wolf", "fox", "fairy", "troll", "ogre",
    "alien", "soldier", "archer", "rogue", "cleric", "bard", "paladin", "ranger",
    "druid", "golem", "elemental", "spirit", "imp", "gargoyle", "mech", "cyborg",
    "mutant", "cat", "dog", "bear", "frog", "snake", "bat", "fish", "bird",
}


def is_character(subject: str) -> bool:
    lowered = subject.lower()
    return any(word in lowered for word in CHARACTER_WORDS)


def stats(image: Image.Image) -> tuple[float, int, float]:
    rgba = np.asarray(image.convert("RGBA"))
    alpha = rgba[..., 3]
    opaque = alpha > 10
    coverage = float(opaque.mean())
    pixels = rgba[..., :3][opaque]
    unique = int(len(np.unique(pixels.reshape(-1, 3), axis=0))) if len(pixels) else 0
    if len(pixels):
        magenta = float(
            ((pixels[:, 0] > 200) & (pixels[:, 1] < 60) & (pixels[:, 2] > 200)).mean()
        )
    else:
        magenta = 0.0
    return coverage, unique, magenta


def keep(image: Image.Image, source: str) -> bool:
    coverage, unique, magenta = stats(image)
    if not (0.04 <= coverage <= 0.65):
        return False
    if unique < 2 or unique > 48:
        return False
    if magenta > 0.002:
        return False
    if source == "icons":
        # 16px icons contain a lot of empty canvas; still fine.
        pass
    return True


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(root / "dataset" / "external"))
    parser.add_argument("--atlas", type=int, default=3000)
    parser.add_argument("--atlas-characters", type=int, default=900)
    parser.add_argument("--atlas-scan", type=int, default=20000)
    parser.add_argument("--icons", type=int, default=1000)
    parser.add_argument("--max-per-subject", type=int, default=3)
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    manifest = []
    seen: set[str] = set()
    subject_counts: dict[str, int] = {}

    def save(image: Image.Image, caption: str, subject: str, source: str, license_name: str) -> bool:
        image = image.convert("RGBA")
        raw = image.tobytes()
        digest = hashlib.sha256(raw).hexdigest()
        if digest in seen:
            return False
        seen.add(digest)
        index = len(manifest)
        name = f"{source}_{index:05d}"
        image.save(out / f"{name}.png", "PNG")
        (out / f"{name}.txt").write_text(caption + "\n", encoding="utf-8")
        manifest.append(
            {
                "file": f"{name}.png",
                "caption": caption,
                "subject": subject,
                "source": source,
                "license": license_name,
                "width": image.width,
                "height": image.height,
            }
        )
        subject_counts[subject] = subject_counts.get(subject, 0) + 1
        return True

    if args.atlas > 0:
        print(f"Scanning Angais/pixel-art-atlas-1.4m (up to {args.atlas_scan} rows)...", flush=True)
        stream = load_dataset("Angais/pixel-art-atlas-1.4m", split="train", streaming=True)
        character_rows = []
        other_rows = []
        scanned = 0
        for row in stream:
            scanned += 1
            subject = str(row.get("subject") or row.get("caption") or "").strip()
            caption = str(row.get("caption") or subject).strip()
            if not subject or not keep(row["image"], "atlas"):
                continue
            full = f"{caption}, {STYLE_SUFFIX}"
            target = character_rows if is_character(subject) else other_rows
            target.append((row["image"], full, subject))
            if scanned % 2000 == 0:
                print(f"  scanned {scanned}: {len(character_rows)} characters, {len(other_rows)} other", flush=True)
            if scanned >= args.atlas_scan and len(character_rows) >= args.atlas_characters:
                break

        taken = 0
        quota_chars = min(args.atlas_characters, len(character_rows))
        for image, full, subject in character_rows[:quota_chars]:
            if subject_counts.get(subject, 0) >= args.max_per_subject:
                continue
            if save(image, full, subject, "atlas", "CC0-1.0"):
                taken += 1
        quota_other = max(0, args.atlas - taken)
        for image, full, subject in other_rows[:quota_other]:
            if subject_counts.get(subject, 0) >= args.max_per_subject:
                continue
            if save(image, full, subject, "atlas", "CC0-1.0"):
                taken += 1
            if taken >= args.atlas:
                break
        print(f"Atlas saved: {taken} ({quota_chars} character slots)", flush=True)

    if args.icons > 0:
        print(f"Streaming azygod/pixelart-172k for {args.icons} sprites...", flush=True)
        stream = load_dataset("azygod/pixelart-172k", split="train", streaming=True)
        taken = 0
        for row in stream:
            if row.get("flags"):
                continue
            subject = str(row.get("text") or row.get("caption") or "").strip()
            caption = str(row.get("caption") or subject).strip()
            if not subject or subject_counts.get(subject, 0) >= args.max_per_subject:
                continue
            if not keep(row["image"], "icons"):
                continue
            full = f"{caption}, {STYLE_SUFFIX}"
            if save(row["image"], full, subject, "icons", "MIT"):
                taken += 1
                if taken % 100 == 0:
                    print(f"  icons {taken}/{args.icons}", flush=True)
                if taken >= args.icons:
                    break
        print(f"Icons saved: {taken}", flush=True)

    (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nSaved {len(manifest)} sprites to {out}", flush=True)


if __name__ == "__main__":
    main()
