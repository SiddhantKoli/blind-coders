#!/usr/bin/env python3
"""Generate the Blind Coders icon set deterministically.

Mark: a dark warm rounded tile with a gold dot-matrix "B" (braille-inspired),
a faint braille dot field, and a small real braille cell for "b" (dots 1+2)
tucked in the bottom-right corner. Colours match the landing page:
dark #17130E tile, gold #D4AF37 dots, cream #F5EFE0 (light variant).

Sources of truth written by this script:
  icons/stable/blindcoders_cnl.svg   dark tile mark (normal)
  icons/stable/blindcoders_clt.svg   gold dots, transparent (light)
  icons/stable/blindcoders_cnl_w80_b8.svg  80% mark + border (macOS types)
  (same three mirrored under icons/insider/)

Raster outputs (all derived from one 1024px master, LANCZOS downscale):
  icons/stable/png/blindcoders-{16,32,48,256,512}.png
  src/stable/resources/win32/code.ico        (16,20,24,32,48,64,96,128,256)
  src/stable/resources/win32/code_70x70.png, code_150x150.png  (Start tiles)
  src/stable/resources/win32/inno-big-*.bmp, inno-small-*.bmp  (Inno Setup)
  build/windows/msi/resources/stable/wix-banner.bmp, wix-dialog.bmp (WiX)
  src/stable/resources/win32/<type>.ico      (file-type icons, new badge)
  src/stable/resources/linux/code.png        (512)
  src/stable/resources/server/code-192.png, code-512.png, favicon.ico
  src/stable/src/vs/workbench/browser/media/code-icon.svg

Run from the repo root:  python3 icons/generate_blindcoders_icons.py
Requires Pillow only. No network, no API keys.
"""

import math
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent

# --- Brand -----------------------------------------------------------------
DARK_TOP = (29, 24, 17)      # #1D1811 gradient top
DARK_BOTTOM = (18, 16, 11)   # #12100B gradient bottom
DARK = (23, 19, 14)          # #17130E tile base
GOLD = (212, 175, 55)        # #D4AF37
GOLD_HEX = "#D4AF37"
DARK_HEX = "#17130E"
CREAM_HEX = "#F5EFE0"

MASTER = 1024                 # supersampled master size
TILE = 0.015625                # tile inset as fraction of canvas (8/512)
TILE_R = 0.21875               # corner radius as fraction (112/512)

# Dot-matrix "B": 5 cols x 7 rows, 1 = dot on.
B_PATTERN = [
    "11110",
    "10001",
    "10001",
    "11110",
    "10001",
    "10001",
    "11110",
]
B_PITCH = 54 / 512             # grid pitch as fraction of canvas
B_DOT_R = 18 / 512             # dot radius as fraction of canvas

FIELD_PITCH = 64 / 512         # faint background dot field
FIELD_R = 6 / 512
FIELD_ALPHA = 16

# Mini braille cell for "b" (dots 1+2 = top two of the left column).
CELL_ORIGIN = (424 / 512, 420 / 512)
CELL_PITCH = 16 / 512
CELL_R = 5 / 512
CELL_FILLED = {(0, 0), (0, 1)}
CELL_FAINT_ALPHA = 45


def b_dot_centers():
    """(x, y) dot centres of the B, in 0..1 canvas fractions."""
    cols = len(B_PATTERN[0])
    rows = len(B_PATTERN)
    w = (cols - 1) * B_PITCH
    h = (rows - 1) * B_PITCH
    x0 = 0.5 - w / 2
    y0 = 0.5 - h / 2
    pts = []
    for r, row in enumerate(B_PATTERN):
        for c, ch in enumerate(row):
            if ch == "1":
                pts.append((x0 + c * B_PITCH, y0 + r * B_PITCH))
    return pts


def _inside_tile(x, y, margin=0.02):
    """True if (x, y) in unit coords lies inside the rounded tile."""
    t = TILE + margin
    r = TILE_R
    # Clamp to the corner-centre box, then check distance to nearest corner centre.
    cx = min(max(x, t + r), 1 - t - r)
    cy = min(max(y, t + r), 1 - t - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def field_dot_centers():
    pts = []
    n = int(1 / FIELD_PITCH)
    for i in range(n + 1):
        for j in range(n + 1):
            x = i * FIELD_PITCH
            y = j * FIELD_PITCH
            # Keep the field out of the B's bounding box so the letter stays crisp.
            if 0.20 < x < 0.78 and 0.12 < y < 0.86:
                continue
            if not _inside_tile(x, y):
                continue
            pts.append((x, y))
    return pts


def cell_dots():
    """(x, y, filled) for the 2x3 braille cell."""
    out = []
    for c in range(2):
        for r in range(3):
            out.append((
                CELL_ORIGIN[0] + c * CELL_PITCH,
                CELL_ORIGIN[1] + r * CELL_PITCH,
                (c, r) in CELL_FILLED,
            ))
    return out


# --- SVG -------------------------------------------------------------------
def _circles(pts, r, fill, opacity=None):
    op = "" if opacity is None else f' fill-opacity="{opacity}"'
    return "\n".join(
        f'  <circle cx="{x * 512:.2f}" cy="{y * 512:.2f}" r="{r * 512:.2f}"'
        f' fill="{fill}"{op}/>'
        for x, y in pts
    )


def svg_cnl():
    """Dark tile mark."""
    field = _circles(field_dot_centers(), FIELD_R, GOLD_HEX,
                     opacity=FIELD_ALPHA / 255)
    b = _circles(b_dot_centers(), B_DOT_R, GOLD_HEX)
    cell = "\n".join(
        f'  <circle cx="{x * 512:.2f}" cy="{y * 512:.2f}" r="{CELL_R * 512:.2f}"'
        f' fill="{GOLD_HEX}"'
        + ("" if filled else f' fill-opacity="{CELL_FAINT_ALPHA / 255:.2f}"')
        + "/>"
        for x, y, filled in cell_dots()
    )
    t = TILE * 512
    size = 512 - 2 * t
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- Blind Coders mark: dark tile, gold braille-dot "B". Generated by icons/generate_blindcoders_icons.py -->
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1D1811"/>
      <stop offset="1" stop-color="#12100B"/>
    </linearGradient>
  </defs>
  <rect x="{t:.1f}" y="{t:.1f}" width="{size:.1f}" height="{size:.1f}" rx="{TILE_R * 512:.1f}" fill="url(#tile)" stroke="{GOLD_HEX}" stroke-opacity="0.45" stroke-width="5"/>
{field}
{b}
{cell}
</svg>
"""


def svg_clt():
    """Light variant: gold dots only, transparent background."""
    b = _circles(b_dot_centers(), B_DOT_R, GOLD_HEX)
    cell = "\n".join(
        f'  <circle cx="{x * 512:.2f}" cy="{y * 512:.2f}" r="{CELL_R * 512:.2f}"'
        f' fill="{GOLD_HEX}"'
        + ("" if filled else f' fill-opacity="{CELL_FAINT_ALPHA / 255:.2f}"')
        + "/>"
        for x, y, filled in cell_dots()
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- Blind Coders mark (light): gold braille-dot "B" on transparent. Generated by icons/generate_blindcoders_icons.py -->
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
{b}
{cell}
</svg>
"""


def svg_cnl_w80_b8():
    """80%-scaled mark with a gold border (upstream w80_b8 variant)."""
    inner = svg_cnl()
    body = inner.split("<svg ", 1)[1].split(">", 1)[1].rsplit("</svg>", 1)[0]
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- Blind Coders mark, 80% with border. Generated by icons/generate_blindcoders_icons.py -->
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect x="5" y="5" width="502" height="502" fill="none" stroke="{GOLD_HEX}" stroke-width="10"/>
  <g transform="translate(51.2 51.2) scale(0.8)">
{body}
  </g>
</svg>
"""


# --- PNG -------------------------------------------------------------------
def _lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_master(size=MASTER):
    """Render the full dark-tile mark at `size` px (RGBA)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    t = TILE * size
    tile = size - 2 * t
    # Vertical gradient tile.
    grad = Image.new("RGB", (1, size))
    grad.putdata([_lerp(DARK_TOP, DARK_BOTTOM, y / max(size - 1, 1))
                  for y in range(size)])
    grad = grad.resize((size, size))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [t, t, t + tile, t + tile], radius=TILE_R * size, fill=255)
    img.paste(Image.merge("RGBA", (*grad.split(), mask)), (0, 0), mask)
    # NOTE: PIL's ImageDraw does NOT blend semi-transparent fills — it
    # replaces pixels, leaving holes in the tile. So every element drawn
    # with alpha < 255 goes on a separate overlay that is composited.
    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    # Subtle gold stroke around the tile.
    d.rounded_rectangle([t, t, t + tile, t + tile], radius=TILE_R * size,
                        outline=GOLD + (115,), width=max(2, size // 200))
    # Faint braille dot field.
    for x, y in field_dot_centers():
        r = FIELD_R * size
        d.ellipse([x * size - r, y * size - r, x * size + r, y * size + r],
                  fill=GOLD + (FIELD_ALPHA,))
    # Gold dot-matrix B.
    for x, y in b_dot_centers():
        r = B_DOT_R * size
        d.ellipse([x * size - r, y * size - r, x * size + r, y * size + r],
                  fill=GOLD + (255,))
    # Mini braille cell for "b".
    for x, y, filled in cell_dots():
        r = CELL_R * size
        alpha = 255 if filled else CELL_FAINT_ALPHA
        d.ellipse([x * size - r, y * size - r, x * size + r, y * size + r],
                  fill=GOLD + (alpha,))
    img.alpha_composite(overlay)
    return img


def downscale(img, size):
    return img.resize((size, size), Image.LANCZOS) if img.size[0] != size else img


def write(path, img):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)
    print(f"  {path.relative_to(ROOT)}  {img.size[0]}x{img.size[1]}"
          f"  {path.stat().st_size} bytes")


def paste_on(img, canvas_size, bg, pos, logo_size):
    """Paste a resized mark onto a solid canvas; returns the canvas image."""
    canvas = Image.new("RGBA", canvas_size, bg + (255,))
    logo = downscale(img, logo_size)
    canvas.alpha_composite(logo, pos)
    return canvas


def main():
    print("Blind Coders icon generator")
    master = draw_master()
    print(f"master: {master.size[0]}x{master.size[1]}")

    # 1. SVG sources (stable + insider mirrors).
    svgs = {
        "blindcoders_cnl.svg": svg_cnl(),
        "blindcoders_clt.svg": svg_clt(),
        "blindcoders_cnl_w80_b8.svg": svg_cnl_w80_b8(),
    }
    for quality in ("stable", "insider"):
        for name, text in svgs.items():
            p = ROOT / "icons" / quality / name
            p.write_text(text, encoding="utf-8")
            print(f"  {p.relative_to(ROOT)}  {p.stat().st_size} bytes")

    # 2. Canonical PNG size set.
    png_dir = ROOT / "icons" / "stable" / "png"
    for s in (512, 256, 48, 32, 16):
        write(png_dir / f"blindcoders-{s}.png", downscale(master, s))

    win32 = ROOT / "src" / "stable" / "resources" / "win32"
    linux = ROOT / "src" / "stable" / "resources" / "linux"
    server = ROOT / "src" / "stable" / "resources" / "server"

    # 3. Linux + server PNGs.
    write(linux / "code.png", downscale(master, 512))
    write(server / "code-512.png", downscale(master, 512))
    write(server / "code-192.png", downscale(master, 192))

    # 4. Start tiles (transparent; upstream geometry).
    write(win32 / "code_70x70.png", _tile(master, (70, 70), 45, (12, 12)))
    write(win32 / "code_150x150.png", _tile(master, (150, 150), 64, (44, 25)))

    # 5. Main Windows .ico + server favicon.
    ico_sizes = [(16, 16), (20, 20), (24, 24), (32, 32), (48, 48),
                 (64, 64), (96, 96), (128, 128), (256, 256)]
    write_ico(win32 / "code.ico", master, ico_sizes)
    write_ico(server / "favicon.ico", master, [(16, 16), (32, 32), (48, 48)])

    # 6. Inno Setup wizard bitmaps (white bg, centred mark).
    for (w, h), logo in zip(
            [(164, 314), (192, 386), (246, 459), (273, 556), (328, 604),
             (355, 700), (410, 797)],
            [126, 147, 190, 211, 255, 273, 317]):
        scale = {164: "100", 192: "125", 246: "150", 273: "175",
                 328: "200", 355: "225", 410: "250"}[w]
        bmp = paste_on(master, (w, h), (255, 255, 255),
                       ((w - logo) // 2, (h - logo) // 2), logo)
        write(win32 / f"inno-big-{scale}.bmp", bmp.convert("RGB"))
    for (w, h), logo in zip(
            [(55, 55), (64, 68), (83, 80), (92, 97), (110, 106),
             (119, 123), (138, 140)],
            [44, 52, 63, 76, 86, 103, 116]):
        scale = {55: "100", 64: "125", 83: "150", 92: "175",
                 110: "200", 119: "225", 138: "250"}[w]
        bmp = paste_on(master, (w, h), (255, 255, 255),
                       ((w - logo) // 2, (h - logo) // 2), logo)
        write(win32 / f"inno-small-{scale}.bmp", bmp.convert("RGB"))

    # 7. WiX MSI banner / dialog bitmaps (white bg; upstream geometry).
    msi = ROOT / "build" / "windows" / "msi" / "resources" / "stable"
    write(msi / "wix-banner.bmp",
          paste_on(master, (493, 58), (255, 255, 255), (438, 6), 50)
          .convert("RGB"))
    write(msi / "wix-dialog.bmp",
          paste_on(master, (493, 312), (255, 255, 255), (22, 152), 120)
          .convert("RGB"))

    # 8. Workbench media icon (light variant, 1024 dims like build_media).
    media = (ROOT / "src" / "stable" / "src" / "vs" / "workbench" / "browser"
             / "media" / "code-icon.svg")
    media.parent.mkdir(parents=True, exist_ok=True)
    media.write_text(svg_clt().replace('width="512" height="512"',
                                        'width="1024" height="1024"'),
                     encoding="utf-8")
    print(f"  {media.relative_to(ROOT)}  {media.stat().st_size} bytes")

    # 9. File-type .icos: re-badge each with the new mark (upstream geometry:
    #    64px logo at +150+185 on the 256px frame, then downscale to all sizes).
    badge = downscale(master, 64)
    for ico in sorted(win32.glob("*.ico")):
        if ico.name in ("code.ico",):
            continue
        base = Image.open(ico)
        frame = base.copy()
        frame = frame.resize((256, 256), Image.LANCZOS) if frame.size != (256, 256) else frame
        frame = frame.convert("RGBA")
        frame.alpha_composite(badge, (150, 185))
        write_ico(ico, frame, ico_sizes)
    print("done.")


def _tile(master, canvas_size, logo_size, pos):
    canvas = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    canvas.alpha_composite(downscale(master, logo_size), pos)
    return canvas


def write_ico(path, base_256, sizes):
    """Write a multi-size .ico from a 256px RGBA base image."""
    path.parent.mkdir(parents=True, exist_ok=True)
    base = base_256.convert("RGBA")
    if base.size != (256, 256):
        base = base.resize((256, 256), Image.LANCZOS)
    base.save(path, format="ICO", sizes=sizes)
    print(f"  {path.relative_to(ROOT)}  {len(sizes)} sizes"
          f"  {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
