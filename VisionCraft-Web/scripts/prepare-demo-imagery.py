"""Optimize the art-directed input photos and scene references for the demo."""

import argparse
from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ("mint-scooter", "blue-bottle", "coral-backpack", "vintage-camera")
SCENES = ("forest", "mountain", "coast", "studio")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    for name in (*SAMPLES, *(f"scene-{scene}" for scene in SCENES)):
        target = ROOT / "src" / "assets" / ("demo-scenes" if name.startswith("scene-") else "demo-samples")
        target.mkdir(parents=True, exist_ok=True)
        with Image.open(args.source / f"{name}.png") as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((960, 640) if name.startswith("scene-") else (1200, 800), Image.Resampling.LANCZOS)
            output = target / f"{name.removeprefix('scene-')}.webp"
            image.save(output, "WEBP", quality=90, method=6)
            print(f"{output.relative_to(ROOT)}: {image.width}x{image.height}, {output.stat().st_size // 1024} KiB", flush=True)


if __name__ == "__main__":
    main()
