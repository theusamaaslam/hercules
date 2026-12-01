"""Hercules brand mark — geometry source of truth.

Three candidate marks, drawn from the same primitives so the PNG preview and the
SVG agree exactly:

  A. portico  — an arch (a gate) whose latch bar doubles as the crossbar of an H.
                Reads as: the approval gate, the Pillars of Hercules, a monogram.
  B. keyway   — a solid shield with a negative-space keyhole. Conventional and
                the most stable of the three at 16 px.
  C. pillars  — two tapered columns with capitals and a beam: the most literal
                Hercules reference, and the busiest.

Run:  python scripts/brand/design.py
Out:  brand/mark.svg, brand/mark-mono.svg, brand/mark-ink.svg, brand/preview.png
"""

from __future__ import annotations

import pathlib

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
BRAND = ROOT / "brand"

MIDNIGHT_TOP = (19, 35, 61)
MIDNIGHT_BOTTOM = (10, 20, 36)
WHITE = (247, 249, 252)
BRONZE = (224, 163, 62)

PLATE_BOX = (4, 4, 124, 124)   # 120-unit plate inside the 128 canvas: clear space
PLATE_RADIUS = 30

# --- Candidate A: arch -------------------------------------------------------
A_LEG_L, A_LEG_R = 46, 82      # leg centrelines
A_STROKE = 17                   # leg width; head annulus uses the same
A_ARC_CY = 56                   # shoulder line: centre of the semicircular head
A_ARC_R = 18                    # centreline radius of the head
A_LEG_BOTTOM = 99
A_BAR_TOP, A_BAR_BOTTOM = 72, 85

# --- Candidate B: shield -----------------------------------------------------
B_HALF, B_TOP, B_APEX = 34, 30, 104
B_KEY_R, B_KEY_CY, B_KEY_W, B_KEY_BOTTOM = 9, 62, 9, 92

# --- Candidate C: columns ----------------------------------------------------
C_SHAFT_L, C_SHAFT_R, C_SHAFT_W = 48, 80, 15
C_CAP_TOP, C_CAP_BOTTOM = 34, 44
C_BEAM_TOP, C_BEAM_BOTTOM = 44, 52


def _font(size: int) -> ImageFont.FreeTypeFont:
    for d in (pathlib.Path(r"C:\Windows\Fonts"), pathlib.Path("/usr/share/fonts/truetype/dejavu")):
        for name in ("segoeuib.ttf", "DejaVuSans-Bold.ttf"):
            if (d / name).exists():
                return ImageFont.truetype(str(d / name), size)
    return ImageFont.load_default(size)


def _plate(size: int) -> Image.Image:
    k = size / 128.0
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    grad = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(grad)
    for y in range(size):
        t = y / max(size - 1, 1)
        d.line(
            [(0, y), (size, y)],
            fill=tuple(round(a + (b - a) * t) for a, b in zip(MIDNIGHT_TOP, MIDNIGHT_BOTTOM)) + (255,),
        )
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [v * k for v in PLATE_BOX], radius=round(PLATE_RADIUS * k), fill=255
    )
    img.paste(grad, (0, 0), mask)
    return img


def _layer(size: int):
    return Image.new("RGBA", (size, size), (0, 0, 0, 0)), size / 128.0


def draw_portico(size: int, body=WHITE, accent=BRONZE, bold: float = 1.0) -> Image.Image:
    layer, k = _layer(size)
    d = ImageDraw.Draw(layer)
    s = A_STROKE * bold
    outer, inner = A_ARC_R + s / 2, max(A_ARC_R - s / 2, 0.5)

    # Head first (a half annulus), then cut it at the shoulder line.
    d.ellipse(
        [(64 - outer) * k, (A_ARC_CY - outer) * k, (64 + outer) * k, (A_ARC_CY + outer) * k], fill=body
    )
    d.ellipse(
        [(64 - inner) * k, (A_ARC_CY - inner) * k, (64 + inner) * k, (A_ARC_CY + inner) * k],
        fill=(0, 0, 0, 0),
    )
    d.rectangle([0, A_ARC_CY * k, size, size], fill=(0, 0, 0, 0))

    # Legs and latch bar.
    for cx in (A_LEG_L, A_LEG_R):
        d.rectangle(
            [(cx - s / 2) * k, A_ARC_CY * k, (cx + s / 2) * k, A_LEG_BOTTOM * k], fill=body
        )
    bar_x0, bar_x1 = A_LEG_L + s / 2, A_LEG_R - s / 2
    d.rounded_rectangle(
        [bar_x0 * k, A_BAR_TOP * k, bar_x1 * k, A_BAR_BOTTOM * k], radius=max(round(2 * k), 1), fill=accent
    )
    return layer


def draw_keyway(size: int, body=WHITE, accent=BRONZE, bold: float = 1.0) -> Image.Image:
    layer, k = _layer(size)
    d = ImageDraw.Draw(layer)
    half = B_HALF * bold
    d.rounded_rectangle(
        [(64 - half) * k, B_TOP * k, (64 + half) * k, (B_APEX - 16) * k],
        radius=round(11 * k),
        fill=body,
    )
    d.polygon(
        [((64 - half) * k, (B_APEX - 30) * k), ((64 + half) * k, (B_APEX - 30) * k), (64 * k, B_APEX * k)],
        fill=body,
    )
    # Keyhole punched through, so any background shows through it.
    d.ellipse(
        [(64 - B_KEY_R) * k, (B_KEY_CY - B_KEY_R) * k, (64 + B_KEY_R) * k, (B_KEY_CY + B_KEY_R) * k],
        fill=(0, 0, 0, 0),
    )
    d.polygon(
        [
            ((64 - B_KEY_W / 2) * k, (B_KEY_CY + 3) * k),
            ((64 + B_KEY_W / 2) * k, (B_KEY_CY + 3) * k),
            ((64 + B_KEY_W / 2 + 4) * k, B_KEY_BOTTOM * k),
            ((64 - B_KEY_W / 2 - 4) * k, B_KEY_BOTTOM * k),
        ],
        fill=(0, 0, 0, 0),
    )
    return layer


def draw_pillars(size: int, body=WHITE, accent=BRONZE, bold: float = 1.0) -> Image.Image:
    layer, k = _layer(size)
    d = ImageDraw.Draw(layer)
    w = C_SHAFT_W * bold
    for cx in (C_SHAFT_L, C_SHAFT_R):
        d.rectangle([(cx - w / 2) * k, C_CAP_BOTTOM * k, (cx + w / 2) * k, 100 * k], fill=body)
        d.rectangle(
            [(cx - w / 2 - 3) * k, C_CAP_TOP * k, (cx + w / 2 + 3) * k, C_CAP_BOTTOM * k], fill=body
        )
    d.rectangle(
        [(C_SHAFT_L - w / 2 - 3) * k, C_BEAM_TOP * k, (C_SHAFT_R + w / 2 + 3) * k, C_BEAM_BOTTOM * k],
        fill=accent,
    )
    return layer


CANDIDATES = [
    ("A. Portico", draw_portico, "Gate + latch: the approval boundary, and an H"),
    ("B. Keyway", draw_keyway, "Shield with a keyhole: conventional, safest at 16px"),
    ("C. Pillars", draw_pillars, "Two columns and a beam: literal Hercules"),
]


def contact_sheet() -> None:
    pad, col_w, block_h = 34, 372, 300
    width, height = pad * 2 + col_w * 3, 158 + block_h
    sheet = Image.new("RGB", (width, height), (23, 25, 30))
    d = ImageDraw.Draw(sheet)
    d.text((pad, 28), "Hercules  ·  brand mark candidates", font=_font(28), fill=WHITE)
    d.text(
        (pad, 66),
        "Same primitives as the SVG. 128 / 40 / 16 px on the navy plate, then 128 px on paper.",
        font=_font(15),
        fill=(148, 156, 170),
    )

    for c, (label, fn, why) in enumerate(CANDIDATES):
        x = pad + c * col_w
        d.text((x, 104), label, font=_font(21), fill=WHITE)
        d.text((x, 130), why, font=_font(14), fill=(148, 156, 170))
        y = 158
        big = _plate(128)
        big.alpha_composite(fn(128))
        sheet.paste(big, (x, y), big)
        for i, s in enumerate((40, 16)):
            sm = _plate(s)
            sm.alpha_composite(fn(s, bold=1.1 if s <= 40 else 1.0))
            sheet.paste(sm, (x + 148 + i * 54, y + 44), sm)
            d.text((x + 148 + i * 54, y + 44 + s + 6), f"{s} px", font=_font(13), fill=(120, 128, 142))
        on_paper = Image.new("RGB", (128, 128), (245, 247, 250))
        on_paper.paste(fn(128), (0, 0), fn(128))
        sheet.paste(on_paper, (x, y + 150))
        d.text((x + 140, y + 150 + 56), "on paper", font=_font(13), fill=(120, 128, 142))

    sheet.save(BRAND / "preview.png", optimize=True)
    print(f"wrote {BRAND / 'preview.png'}")


def svg_portico(path: pathlib.Path, body: str, accent: str, plate: bool) -> None:
    s = A_STROKE
    bar_x, bar_w = A_LEG_L + s / 2, A_LEG_R - A_LEG_L - s
    head = f"M {A_LEG_L} {A_ARC_CY} A {A_ARC_R} {A_ARC_R} 0 0 1 {A_LEG_R} {A_ARC_CY}"
    legs = f"M {A_LEG_L} {A_ARC_CY} L {A_LEG_L} {A_LEG_BOTTOM} M {A_LEG_R} {A_ARC_CY} L {A_LEG_R} {A_LEG_BOTTOM}"
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" '
        'role="img" aria-labelledby="title">',
        '  <title id="title">Hercules</title>',
    ]
    if plate:
        out += [
            "  <defs>",
            '    <linearGradient id="plate" x1="0" y1="0" x2="0" y2="1">',
            '      <stop offset="0" stop-color="#13233d"/>',
            '      <stop offset="1" stop-color="#0a1424"/>',
            "    </linearGradient>",
            "  </defs>",
            '  <rect x="4" y="4" width="120" height="120" rx="30" fill="url(#plate)"/>',
            '  <rect x="4.75" y="4.75" width="118.5" height="118.5" rx="29.25" fill="none" '
            'stroke="#ffffff" stroke-opacity="0.08" stroke-width="1.5"/>',
        ]
    out += [
        f'  <path d="{head}" fill="none" stroke="{body}" stroke-width="{s}" stroke-linecap="butt"/>',
        f'  <path d="{legs}" fill="none" stroke="{body}" stroke-width="{s}" stroke-linecap="butt"/>',
        f'  <rect x="{bar_x}" y="{A_BAR_TOP}" width="{bar_w}" height="{A_BAR_BOTTOM - A_BAR_TOP}" '
        f'rx="2" fill="{accent}"/>',
        "</svg>",
    ]
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"wrote {path}")


def legibility() -> None:
    k = 16 / 128.0
    gap = A_LEG_R - A_LEG_L - A_STROKE
    print("\n16 px legibility (device pixels at a 16 px render):")
    print(f"  leg stroke    {A_STROKE * k:.2f} px   (needs >= 1.5)")
    print(f"  opening       {gap * k:.2f} px   (needs >= 1.0 to read as two legs)")
    print(f"  latch bar     {gap * k:.2f} x {(A_BAR_BOTTOM - A_BAR_TOP) * k:.2f} px")
    print(f"  head diameter {(2 * (A_ARC_R + A_STROKE / 2)) * k:.2f} px")


if __name__ == "__main__":
    BRAND.mkdir(parents=True, exist_ok=True)
    svg_portico(BRAND / "mark.svg", "#f7f9fc", "#e0a33e", plate=True)
    svg_portico(BRAND / "mark-mono.svg", "#ffffff", "#ffffff", plate=False)
    svg_portico(BRAND / "mark-ink.svg", "#111c2e", "#b4761b", plate=False)
    contact_sheet()
    legibility()
