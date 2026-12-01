# Brand

Hercules is an AI application security platform. The identity is built to look like
infrastructure — a gate, a boundary, a recorded decision — rather than like a scanner.

## The mark: Portico

Two pillars carry a lintel: the **arch is a gate**, and the **latch bar doubles as the
crossbar of an H**. Three readings, one silhouette:

- **The gate** — every autonomous action in Hercules passes an approval boundary. The
  mark is that boundary, not the action behind it.
- **The Pillars of Hercules** — the classical reference, kept structural instead of
  illustrative. No lion, no club, no shield: those read as a game or a consumer product.
- **The monogram** — at a glance it is an `H`, so it survives being shown alone, at 16 px,
  in a browser tab where nobody reads the wordmark.

The latch bar is the only coloured element. It is the deliberate accent: the point where
the gate closes.

### Construction

Drawn on a 128-unit grid, so every dimension is an integer and the SVG stays byte-small.

| Element | Geometry |
|---|---|
| Canvas | 128 × 128 |
| Plate | 120 × 120 at (4, 4), corner radius 30 — the clear space is the 4-unit margin |
| Legs | centrelines at x = 46 and x = 82, stroke 17, from y = 56 to y = 99 |
| Head | semicircle, centre (64, 56), centreline radius 18, same 17-unit stroke |
| Opening | 19 units wide (≈ 2.4 px at 16 px: the two legs never merge) |
| Latch bar | x 54.5 → 73.5, y 72 → 85, radius 2, bronze |
| Stroke at 16 px | 2.12 px — above the 1.5 px legibility floor |

The opening is exactly the width of the latch bar, so the bar meets the inner faces of
both legs and the mark reads as a single piece of metalwork.

### The wordmark

**Hercules**, sentence case, set in **Manrope** at semibold with tight tracking. It is
live text next to the mark, never baked into an SVG — which is why the sidebar renders
`APP_CONFIG.name` rather than an image. Only the login *account name* is upper case
(`HERCULES`), because the server compares it literally.

## Colour

Two brand colours, one neutral system. The platform UI uses the full token palette in
`web/src/app/globals.css`; the mark uses only the first three.

| Role | Value | Use |
|---|---|---|
| Midnight | `#13233d` → `#0a1424` (gradient) | plate, social cards, the auth hero |
| Bronze | `#e0a33e` | the latch bar, rules, accents. Never as body text on white |
| Paper / White | `#f7f9fc` | the arch on the plate |
| Ink | `#111c2e` | the arch on light backgrounds |
| Bronze ink | `#b4761b` | the latch bar on light backgrounds |

The mark's palette and the console's palette are related but not identical. The console runs
on the **"editorial instrument"** system in `web/src/app/globals.css`:

| Role | Light | Dark | Use |
|---|---|---|---|
| canvas | `#faf9f6` | `#0c0f13` | the page; warm paper, never pure white |
| panel | `#ffffff` | `#14181d` | cards, tables, sidebar |
| well | `#f3f2ef` | `#080b0f` | recessed: inputs, code, evidence blocks, stripes |
| line hairline | `#e0e0dc` | `white / 9%` | separators |
| line strong | `#888c91` | `white / 34%` | control boundaries — measured ≥3:1 (WCAG 1.4.11) |
| text 1 / 2 / 3 | `#1d2126` / `#5f646a` / `#6b6f75` | `#eff1f4` / `#abb0b6` / `#91969c` | body / secondary / captions |
| primary | `#1f232a` | `#e3e7ea` | **actions are ink**, not a brand hue |
| copper | `#bc7939` | `#e4a86b` | focus ring, links, rules, evidence accent |
| severity | 5 anchors + inks | same tokens, dark values | the only saturated family in the UI |

Two rules follow from this and are worth stating plainly:

- **Actions are ink and attention is copper.** No blue buttons, no coloured primary. Copper never
  carries small text; it marks focus, links and *evidence*.
- **Severity owns saturation.** Critical is a solid fill, high a tint with an edge, medium a soft
  tint, low an outline only, info a tint. Emphasis encodes severity, so the ladder still reads in
  greyscale and for colour-blind users.

The five theme presets (Default, Brutalist, Neon, Soft Pop, Tangerine) each mirror their legacy
tokens onto the new names, so a preset still changes the whole console rather than just the parts
that happened to keep the old names.

## Typography

| Role | Face | Notes |
|---|---|---|
| Display / headings | Manrope (variable, self-hosted) | card, dialog and sheet titles |
| Body / UI | Geist (variable, self-hosted) | the default user-selectable face |
| Code, IDs, evidence | Geist Mono | transcripts, headers, request bodies |

All faces load from `node_modules` through `next/font/local`: no network at build or run
time. The font picker in Layout Controls offers only faces that actually ship.

The console uses an 11-step scale, emitted from a **plain `@theme` block** (not
`@theme inline`, or `--text-*--line-height` never emits):

`display` 36/1.08/700 · `h1` 28/1.15/700 · `h2` 22/1.22/650 · `h3` 17/1.35/600 ·
`h4` 15/1.42/600 · `body` 14/1.55 · `body-compact` 13/1.5 · `small` 12/1.45 ·
`caption` 11/1.35/500 · `micro` 10/1.3/600/+0.07em uppercase · `evidence` 13/1.6 mono tabular.

`micro` is the instrument label (column heads, metric captions) and `evidence` is every
machine-generated string — ids, methods, status codes, hashes, sizes. Together they are what
makes a dense table look designed rather than defaulted.

## Density

`[data-density="compact"]` on `<html>` swaps seven variables (rows 40→32px, header 36→28,
cell padding 12/9→8/5, chips 22→20, section stack 24→16, panel padding 16→12). Because the
`Table` primitives read `--row-h` / `--head-h` / `--cell-x` / `--cell-y`, one attribute
compacts all 427 table call sites and every chip that uses `h-(--chip-h)`. A 100-row table
saves ~800px of scrolling.

## Changing the theme safely

Three things break silently if you edit the CSS carelessly:

1. **`npm run generate:presets` parses the file with regexes.** It expects exactly one flat
   `:root { … --primary: … }` block and one flat `.dark { … --primary: … }` block, in that
   order, with no nested braces, plus `:root[data-theme-preset="X"]` blocks whose dark twin
   starts with `.dark`. Restructure those and it writes **empty swatches** with no build error.
   It also reads raw text, so never write those selectors inside a comment.
2. **Preset headers** (`/* label: … value: … */`) are parsed verbatim, trailing spaces and all.
3. **Preset `--primary` values are the theme-picker swatches** and each preset's new-name
   mirrors must equal its legacy tokens (`--canvas` == `--background`, …). `presets` are how
   "keep all five themes" stays true.

## Files

| File | What it is |
|---|---|
| [`brand/mark.svg`](../brand/mark.svg) | primary mark, on the plate |
| [`brand/mark-mono.svg`](../brand/mark-mono.svg) | single colour, transparent — for dark UI, print, stamps |
| [`brand/mark-ink.svg`](../brand/mark-ink.svg) | ink on transparent — for light backgrounds |
| [`web/public/logo.svg`](../web/public/logo.svg) | what the app serves (same as `mark.svg`) |
| [`web/src/app/icon.svg`](../web/src/app/icon.svg) | favicon source, served by the App Router |
| `web/public/favicon.ico` | 16/32/48 px, stroke bumped to 19 units for device-pixel rounding |
| `web/src/app/apple-icon.png` | 180 px, for iOS home screens |
| `web/public/og.png` | 1200 × 630 social card |

Everything raster is generated, never hand-edited:

```bash
python scripts/brand/generate-assets.py   # og.png, apple-icon.png, favicon.ico
python scripts/brand/design.py            # the marks + brand/preview.png
```

Both scripts import the same primitives from `scripts/brand/design.py`, so the SVG and
the PNGs cannot drift apart.

## Usage rules

- **Clear space**: one quarter of the plate width on every side. On the plate, the 4-unit
  margin already provides it.
- **Minimum size**: 16 px on the plate. Below that, drop the plate and use the mono mark.
- **Never** stretch, rotate, recolour the arch, or place the plate on a busy photograph.
- **Never** render the wordmark in bronze, or the mark in a colour outside the table above.
- On light backgrounds use `mark-ink.svg`; on dark backgrounds use `mark.svg` or
  `mark-mono.svg`. Do not put the navy plate on a navy surface.

## The alternatives

`brand/preview.png` shows the chosen mark next to the two candidates it was picked over.
They are kept for reference, not shipped:

- **B. Keyway** — a shield with a keyhole. The most conventional security silhouette and
  the steadiest at 16 px, but it says "antivirus", and half the market uses it.
- **C. Pillars** — two tapered columns with capitals and a beam. The most literal
  Hercules reference and the busiest; the capitals clog below 32 px.

To adopt one, add its draw function to `design.py`'s `CANDIDATES`, render, and copy the
resulting SVG over `web/public/logo.svg` and `web/src/app/icon.svg`.
