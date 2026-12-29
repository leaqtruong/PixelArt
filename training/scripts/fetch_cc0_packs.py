"""Extract REAL (non-AI) CC0 pixel art from the CC0-Public-Domain-Sprites archive.

Source: https://github.com/Papyszoo/CC0-Public-Domain-Sprites
Only packs by Kenney, Dungeon Crawl Stone Soup and Lostgarden (Daniel Cook) are used.
Every pack is hand-made pixel art released under CC0.

The archive is downloaded once to training/dataset/cc0_repo.zip and read in place.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

import numpy as np
import requests
from PIL import Image

ARCHIVE_URL = "https://github.com/Papyszoo/CC0-Public-Domain-Sprites/archive/refs/heads/main.zip"

PACKS = {
    "dcss-characters-and-spells": {
        "prefix": "dcss_character",
        "caption": "pixel art character sprite, 16-bit fantasy game asset",
        "creator": "Dungeon Crawl Stone Soup Team",
        "only": "/player/base/",
    },
    "dcss-monsters-and-creatures": {
        "prefix": "dcss_monster",
        "caption": "pixel art monster sprite, 16-bit fantasy game asset",
        "creator": "Dungeon Crawl Stone Soup Team",
    },
    "dcss-dungeon-environments": {
        "prefix": "dcss_env",
        "caption": "pixel art dungeon environment sprite, 16-bit fantasy game asset",
        "creator": "Dungeon Crawl Stone Soup Team",
    },
    "dcss-items-and-equipment": {
        "prefix": "dcss_item",
        "caption": "pixel art item sprite, 16-bit fantasy game asset",
        "creator": "Dungeon Crawl Stone Soup Team",
    },
    "kenney-tiny-dungeon": {
        "prefix": "kenney_dungeon",
        "caption": "pixel art dungeon game sprite, 16-bit fantasy asset",
        "creator": "Kenney",
    },
    "kenney-tiny-battle": {
        "prefix": "kenney_battle",
        "caption": "pixel art military game sprite, 16-bit strategy asset",
        "creator": "Kenney",
    },
    "kenney-tiny-town": {
        "prefix": "kenney_town",
        "caption": "pixel art town game sprite, 16-bit RPG asset",
        "creator": "Kenney",
    },
    "kenney-tiny-farm": {
        "prefix": "kenney_farm",
        "caption": "pixel art farm game sprite, 16-bit RPG asset",
        "creator": "Kenney",
    },
    "kenney-pixel-platformer": {
        "prefix": "kenney_platformer",
        "caption": "pixel art platformer game sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-pixel-shmup": {
        "prefix": "kenney_shmup",
        "caption": "pixel art space shooter sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-pixel-vehicle-pack": {
        "prefix": "kenney_vehicle",
        "caption": "pixel art vehicle sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-top-down-shooter": {
        "prefix": "kenney_shooter",
        "caption": "pixel art top-down shooter sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-medieval-rts": {
        "prefix": "kenney_rts",
        "caption": "pixel art medieval strategy unit, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-pirate-pack": {
        "prefix": "kenney_pirate",
        "caption": "pixel art pirate game sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-animal-pack-remastered": {
        "prefix": "kenney_animal",
        "caption": "pixel art animal sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-desert-shooter-pack": {
        "prefix": "kenney_desert",
        "caption": "pixel art desert shooter sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-tower-defense-top-down": {
        "prefix": "kenney_tower",
        "caption": "pixel art tower defense sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "lostgarden-hard-vacuum-units": {
        "prefix": "lostgarden_unit",
        "caption": "pixel art sci-fi unit sprite, 16-bit game asset",
        "creator": "Daniel Cook (Lostgarden)",
    },
    "lostgarden-hard-vacuum-terrain": {
        "prefix": "lostgarden_terrain",
        "caption": "pixel art sci-fi terrain sprite, 16-bit game asset",
        "creator": "Daniel Cook (Lostgarden)",
    },
    "lostgarden-hard-vacuum-structures": {
        "prefix": "lostgarden_structure",
        "caption": "pixel art sci-fi structure sprite, 16-bit game asset",
        "creator": "Daniel Cook (Lostgarden)",
    },
    "lostgarden-planet-cute": {
        "prefix": "lostgarden_planet",
        "caption": "pixel art cute planet sprite, 16-bit game asset",
        "creator": "Daniel Cook (Lostgarden)",
    },
    "kenney-sci-fi-rts": {
        "prefix": "kenney_scifi",
        "caption": "pixel art sci-fi strategy unit, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-pico-8-city": {
        "prefix": "kenney_city8",
        "caption": "pixel art city game sprite, low-res 8-bit asset",
        "creator": "Kenney",
    },
    "kenney-pico-8-platformer": {
        "prefix": "kenney_platformer8",
        "caption": "pixel art platformer sprite, low-res 8-bit asset",
        "creator": "Kenney",
    },
    "kenney-space-shooter-extension": {
        "prefix": "kenney_space",
        "caption": "pixel art space shooter sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-sokoban": {
        "prefix": "kenney_sokoban",
        "caption": "pixel art puzzle game sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-sports-pack": {
        "prefix": "kenney_sports",
        "caption": "pixel art sports game sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-top-down-tanks-remastered": {
        "prefix": "kenney_tanks",
        "caption": "pixel art top-down tank sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-planets": {
        "prefix": "kenney_planets",
        "caption": "pixel art planet sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-simple-space": {
        "prefix": "kenney_space_simple",
        "caption": "pixel art space game sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-foliage-sprites": {
        "prefix": "kenney_foliage",
        "caption": "pixel art foliage sprite, 16-bit asset",
        "creator": "Kenney",
    },
    "kenney-background-elements-remastered": {
        "prefix": "kenney_bg",
        "caption": "pixel art background element, 16-bit scenery asset",
        "creator": "Kenney",
        "category": "background",
    },
    "kenney-game-icons": {
        "prefix": "kenney_icon",
        "caption": "pixel art game icon, 16-bit interface asset",
        "creator": "Kenney",
        "category": "icon",
    },
    "kenney-ui-pack-pixel-adventure": {
        "prefix": "kenney_uipixel",
        "caption": "pixel art UI element, 16-bit interface asset",
        "creator": "Kenney",
        "category": "ui",
    },
    "kenney-cursor-pixel-pack": {
        "prefix": "kenney_cursor",
        "caption": "pixel art cursor icon, 8-bit interface pointer",
        "creator": "Kenney",
        "category": "icon",
    },
    "kenney-minimap-pack": {
        "prefix": "kenney_minimap",
        "caption": "pixel art minimap marker icon, 8-bit interface asset",
        "creator": "Kenney",
        "category": "icon",
    },
    "kenney-monochrome-rpg": {
        "prefix": "kenney_monorpg",
        "caption": "1-bit monochrome pixel art RPG sprite, retro game asset",
        "creator": "Kenney",
        "category": "flat",
    },
    "kenney-1-bit-platformer-pack": {
        "prefix": "kenney_1bit",
        "caption": "1-bit monochrome pixel art platformer character sprite, retro game asset",
        "creator": "Kenney",
        "category": "flat",
    },
    "kenney-monster-builder-pack": {
        "prefix": "kenney_monster",
        "caption": "pixel art monster body part, 16-bit creature asset",
        "creator": "Kenney",
        "category": "flat",
    },
    "kenney-emotes-pack": {
        "prefix": "kenney_emote",
        "caption": "pixel art emote icon, 16-bit status badge",
        "creator": "Kenney",
        "category": "icon",
    },
    "pixelboy-medieval-fantasy": {
        "prefix": "pixelboy_medieval",
        "caption": "pixel art medieval fantasy sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelboy-ninja-adventure": {
        "prefix": "pixelboy_ninja",
        "caption": "pixel art ninja adventure sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelboy-parallax-backgrounds": {
        "prefix": "pixelboy_bg",
        "caption": "pixel art parallax background layer, 16-bit landscape scenery",
        "creator": "Pixel-boy",
        "category": "background",
    },
    "pixelboy-prehistoric-platformer": {
        "prefix": "pixelboy_prehistoric",
        "caption": "pixel art prehistoric platformer sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelboy-rpg-battle-system": {
        "prefix": "pixelboy_rpg",
        "caption": "pixel art RPG battle sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelboy-space-shooter": {
        "prefix": "pixelboy_space",
        "caption": "pixel art space shooter sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelboy-top-down-shooter": {
        "prefix": "pixelboy_shooter",
        "caption": "pixel art top-down shooter sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelboy-western-fps-2d": {
        "prefix": "pixelboy_western",
        "caption": "pixel art western FPS sprite, 16-bit asset",
        "creator": "Pixel-boy",
    },
    "pixelfrog-kings-and-pigs": {
        "prefix": "pixelfrog_kings",
        "caption": "pixel art kings and pigs game sprite, 16-bit asset",
        "creator": "Pixel Frog",
    },
    "pixelfrog-pirate-bomb": {
        "prefix": "pixelfrog_pirate",
        "caption": "pixel art pirate bomb game sprite, 16-bit asset",
        "creator": "Pixel Frog",
    },
    "pixelfrog-pixel-adventure-1": {
        "prefix": "pixelfrog_adventure1",
        "caption": "pixel art platformer adventure sprite, 16-bit asset",
        "creator": "Pixel Frog",
    },
    "pixelfrog-pixel-adventure-2": {
        "prefix": "pixelfrog_adventure2",
        "caption": "pixel art platformer adventure sprite, 16-bit asset",
        "creator": "Pixel Frog",
    },
    "devwizard-pixel-art-spells": {
        "prefix": "devwizard_spell",
        "caption": "pixel art spell effect sprite, 16-bit asset",
        "creator": "DevWizard",
    },
    "buch-animated-potions": {
        "prefix": "buch_potion",
        "caption": "pixel art potion sprite, 16-bit asset",
        "creator": "Buch",
    },
    "cc0-explosions-and-fire": {
        "prefix": "cc0_explosion",
        "caption": "pixel art explosion effect sprite, 16-bit asset",
        "creator": "BenHickling & Cuzco",
    },
    "ztn-fire-and-spell-animations": {
        "prefix": "ztn_effect",
        "caption": "pixel art fire spell effect sprite, 16-bit asset",
        "creator": "ztn & Spiney",
    },
    "para-animated-particle-effects-1": {
        "prefix": "para_effect1",
        "caption": "pixel art particle effect sprite, 16-bit asset",
        "creator": "para",
    },
    "para-animated-particle-effects-2": {
        "prefix": "para_effect2",
        "caption": "pixel art particle effect sprite, 16-bit asset",
        "creator": "para",
    },
}


def image_stats(image: Image.Image) -> tuple[float, int]:
    rgba = np.asarray(image.convert("RGBA"))
    alpha = rgba[..., 3]
    opaque = alpha > 10
    coverage = float(opaque.mean())
    pixels = rgba[..., :3][opaque]
    unique = int(len(np.unique(pixels.reshape(-1, 3), axis=0))) if len(pixels) else 0
    return coverage, unique


def keep(image: Image.Image, category: str = "sprite") -> bool:
    width, height = image.size
    coverage, unique = image_stats(image)

    if category == "background":
        # Full-frame pixel-art landscapes and parallax layers; high-colour renders are rejected.
        return (
            32 <= width <= 1024 and 32 <= height <= 1024
            and 0.02 <= coverage <= 1.0
            and 2 <= unique <= 128
        )
    if category == "ui":
        return (
            8 <= width <= 512 and 8 <= height <= 512
            and 0.02 <= coverage <= 1.0
            and 2 <= unique <= 96
        )
    if category == "flat":
        # Small flat-colour sprites/tiles that fill their whole canvas (1-bit packs, parts).
        return (
            8 <= width <= 256 and 8 <= height <= 256
            and 0.02 <= coverage <= 1.0
            and 2 <= unique <= 96
        )
    if category == "icon":
        return (
            6 <= width <= 256 and 6 <= height <= 256
            and 0.02 <= coverage <= 1.0
            and 2 <= unique <= 96
        )
    return (
        8 <= width <= 256 and 8 <= height <= 256
        and 0.02 <= coverage <= 0.95
        and 2 <= unique <= 160
    )


def ensure_archive(path: Path) -> None:
    if path.exists() and path.stat().st_size > 1_000_000:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {ARCHIVE_URL} ...", flush=True)
    response = requests.get(ARCHIVE_URL, timeout=300)
    response.raise_for_status()
    path.write_bytes(response.content)


def caption_for(path: str, meta: dict) -> tuple[str, str]:
    rel = path.split("/sprites/", 1)[-1]
    parts = rel.split("/")
    stem = Path(parts[-1]).stem
    folders = [part for part in parts[:-1] if part]
    subject = re.sub(r"[_\-]+", " ", stem).strip()

    if subject and not re.fullmatch(r"tile[ _]?\d+|\d+", subject, re.IGNORECASE):
        caption = f"{subject}, {meta['caption']}"
    elif folders:
        caption = f"pixel art {' '.join(folders).lower()} sprite, 16-bit game asset"
    else:
        caption = meta["caption"]
    return subject or meta["prefix"], caption


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(root / "dataset" / "real_expanded"))
    parser.add_argument("--archive", default=str(root / "dataset" / "cc0_repo.zip"))
    parser.add_argument("--max-per-pack", type=int, default=0)
    parser.add_argument("--only-packs", default="", help="Comma-separated pack ids to extract (default: all)")
    args = parser.parse_args()
    only_packs = {pack.strip() for pack in args.only_packs.split(",") if pack.strip()}

    archive = Path(args.archive)
    ensure_archive(archive)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    manifest = []
    seen: set[str] = set()
    pack_counts: dict[str, int] = {pack: 0 for pack in PACKS}

    with zipfile.ZipFile(archive) as zf:
        names = zf.namelist()
        top = names[0].split("/")[0] + "/"

        for name in names:
            if not name.endswith(".png") or "/sprites/" not in name:
                continue
            pack = None
            for candidate in PACKS:
                if only_packs and candidate not in only_packs:
                    continue
                if name.startswith(f"{top}packs/{candidate}/sprites/"):
                    pack = candidate
                    break
            if not pack:
                continue
            meta = PACKS[pack]
            only = meta.get("only")
            if only and only not in name:
                continue
            if args.max_per_pack and pack_counts[pack] >= args.max_per_pack:
                continue

            try:
                image = Image.open(io.BytesIO(zf.read(name))).convert("RGBA")
            except Exception:
                continue
            category = meta.get("category", "sprite")
            if not keep(image, category):
                continue

            digest = hashlib.sha256(image.tobytes()).hexdigest()
            if digest in seen:
                continue
            seen.add(digest)

            subject, caption = caption_for(name, meta)
            index = len(manifest)
            file_name = f"{meta['prefix']}_{index:05d}"
            image.save(out / f"{file_name}.png", "PNG")
            (out / f"{file_name}.txt").write_text(caption + "\n", encoding="utf-8")
            manifest.append(
                {
                    "file": f"{file_name}.png",
                    "caption": caption,
                    "subject": subject,
                    "source": pack,
                    "category": category,
                    "creator": meta["creator"],
                    "license": "CC0-1.0",
                    "width": image.width,
                    "height": image.height,
                }
            )
            pack_counts[pack] += 1
            if len(manifest) % 500 == 0:
                print(f"  saved {len(manifest)}...", flush=True)

    (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("\nPer-pack counts:")
    for pack, count in pack_counts.items():
        print(f"  {count:5d}  {pack}")
    print(f"\nSaved {len(manifest)} real CC0 sprites to {out}", flush=True)


if __name__ == "__main__":
    main()
