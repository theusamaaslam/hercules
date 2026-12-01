"""Generate the raster brand assets from the same geometry as the SVG mark.

Run from the repo root:
    python scripts/brand/generate-assets.py

Outputs:
    web/public/og.png               1200x630  social preview
    web/src/app/apple-icon.png       180x180  iOS home screen
    web/public/favicon.ico        16/32/48     browser tab

The mark itself comes from design.py so an SVG change and a raster change cannot
drift apart. The favicon uses a slightly bolder stroke because a 17-unit stroke
lands on ~2.1 device pixels at 16 px, which rounds unevenly.
"""

from __future__ import annotations

import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from design import BRONZE, MIDNIGHT_BOTTOM, MIDNIGHT_TOP, WHITE, _plate, draw_portico  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "web" / "public"
APP = ROOT / "web" / "src" / "app"

MUTED = (150, 163, 184)
SUBTLE = (206, 216, 232)
FONT_DIRS = [pathlib.Path(r"C:\Windows\Fonts"), pathlib.Path("/usr/share/fonts/truetype/dejavu")]


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    for directory in FONT_DIRS:
        candidate = directory / name
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size)


def mark(size: int, bold: float = 1.0, plate: bool = True) -> Image.Image:
    if plate:
        img = _plate(size)
    else:
        img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.alpha_composite(draw_portico(size, bold=bold))
    return img


def social_preview() -> None:
    width, height = 1200, 630
    img = Image.new("RGB", (width, height), MIDNIGHT_BOTTOM)
    draw = ImageDraw.Draw(img)

    for y in range(height):
        t = y / (height - 1)
        draw.line(
            [(0, y), (width, y)],
            fill=tuple(round(a + (b - a) * t) for a, b in zip(MIDNIGHT_TOP, MIDNIGHT_BOTTOM)),
        )

    # A single warm light source behind the mark, and a faint technical grid.
    glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([-40, -120, 700, 620], fill=(224, 163, 62, 30))
    img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")
    draw = ImageDraw.Draw(img)
    for x in range(0, width, 48):
        draw.line([(x, 0), (x, height)], fill=(255, 255, 255), width=1)
    for y in range(0, height, 48):
        draw.line([(0, y), (width, y)], fill=(255, 255, 255), width=1)
    veil = Image.new("RGBA", (width, height), (10, 20, 36, 214))
    img = Image.alpha_composite(img.convert("RGBA"), veil).convert("RGB")
    draw = ImageDraw.Draw(img)

    badge = mark(168)
    img.paste(badge, (96, 96), badge)

    draw.text((96, 306), "Hercules", font=font("segoeuib.ttf", 104), fill=WHITE)
    draw.text(
        (100, 428),
        "AI application security",
        font=font("segoeui.ttf", 44),
        fill=SUBTLE,
    )
    draw.line([(102, 500), (232, 500)], fill=BRONZE, width=6)
    draw.text(
        (100, 524),
        "self-hosted  ·  agentic  ·  evidence-first",
        font=font("segoeui.ttf", 30),
        fill=MUTED,
    )

    img.save(PUBLIC / "og.png", optimize=True)
    print(f"wrote {PUBLIC / 'og.png'}")


def apple_icon() -> None:
    icon = mark(180, bold=1.04)
    icon.save(APP / "apple-icon.png", optimize=True)
    print(f"wrote {APP / 'apple-icon.png'}")


def favicon() -> None:
    base = mark(256, bold=1.12)
    base.save(PUBLIC / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    print(f"wrote {PUBLIC / 'favicon.ico'}")


if __name__ == "__main__":
    PUBLIC.mkdir(parents=True, exist_ok=True)
    social_preview()
    apple_icon()
    favicon()
