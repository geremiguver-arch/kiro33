#!/usr/bin/env python3
"""v7 stage C: generates the SmetaMaster app icon set from one master drawing.

Dark navy + gold per the owner's brief. Everything is drawn locally with PIL
(no network, no external fonts — the wordmark uses the bundled Noto Sans).
Outputs (all into public/icons/):
  icon-192.png, icon-512.png            — any-purpose icons
  icon-maskable-192.png, icon-maskable-512.png — full-bleed with a safe zone
  apple-touch-icon.png                  — 180x180 iOS tile
  favicon-48.png                        — small browser tab icon
  splash-1170x2532.png, splash-1290x2796.png — iOS launch screens
"""

from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

NAVY = (16, 27, 46, 255)        # #101b2e
NAVY_GRID = (58, 80, 120, 60)   # blueprint grid lines
GOLD = (217, 164, 65, 255)      # #d9a441
GOLD_DIM = (184, 132, 44, 255)  # #b8842c
CREAM = (242, 217, 166, 255)

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "public" / "icons"
NOTO_BOLD = REPO / "public" / "fonts" / "NotoSans-Bold.ttf"

MASTER = 2048


def rounded_bg(size: int, radius_ratio: float = 0.22) -> Image.Image:
    """Navy rounded-square canvas with a faint blueprint grid."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(size * radius_ratio)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=NAVY)
    # Grid, clipped to the rounded square: draw it on a mask layer.
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    dl = ImageDraw.Draw(layer)
    step = size // 10
    for i in range(1, 10):
        p = i * step
        dl.line([(p, 0), (p, size)], fill=NAVY_GRID, width=max(2, size // 512))
        dl.line([(0, p), (size, p)], fill=NAVY_GRID, width=max(2, size // 512))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=255)
    img.paste(layer, (0, 0), layer)
    return img


def draw_trowel(d: ImageDraw.Draw, s: int, ox: int, oy: int, scale: float) -> None:
    """A gold plastering trowel: rotated blade + attached handle, one diagonal."""
    import math
    ang = math.radians(45)
    dx, dy = math.cos(ang), -math.sin(ang)   # along the blade, up-right
    px, py = math.cos(ang), math.sin(ang)    # perpendicular

    def pt(cx: float, cy: float, along: float, side: float) -> tuple[int, int]:
        return (ox + int((cx + dx * along + px * side) * s * scale),
                oy + int((cy + dy * along + py * side) * s * scale))

    # Blade: a rotated rectangle centered on (0.56, 0.40), length 0.55, width 0.16.
    cx, cy, half_l, half_w = 0.56, 0.40, 0.275, 0.08
    blade = [pt(cx, cy, half_l, half_w), pt(cx, cy, half_l, -half_w),
             pt(cx, cy, -half_l, -half_w), pt(cx, cy, -half_l, half_w)]
    d.polygon(blade, fill=GOLD)
    # Handle: a thick line continuing the same diagonal through the blade
    # end — reads as one solid tool, no axis-aligned bounding-box distortion.
    handle_w = max(3, int(0.10 * s * scale))
    d.line(
        [pt(cx, cy, -0.20, 0), pt(cx, cy, -0.44, 0)],
        fill=GOLD, width=handle_w,
    )
    # Rounded grip end.
    grip = pt(cx, cy, -0.44, 0)
    gr = handle_w // 2
    d.ellipse([grip[0] - gr, grip[1] - gr, grip[0] + gr, grip[1] + gr], fill=GOLD)


def draw_house_trowel(img: Image.Image, s: int, ox: int, oy: int, scale: float) -> None:
    """The mark: a gold house outline with the trowel crossing in front."""
    d = ImageDraw.Draw(img)
    w = max(3, int(s * 0.045 * scale))
    # House: roof apex, right eave, right base, left base, left eave.
    house = [
        (ox + int(0.50 * s * scale), oy + int(0.06 * s * scale)),
        (ox + int(0.92 * s * scale), oy + int(0.40 * s * scale)),
        (ox + int(0.92 * s * scale), oy + int(0.46 * s * scale)),
        (ox + int(0.78 * s * scale), oy + int(0.46 * s * scale)),
        (ox + int(0.78 * s * scale), oy + int(0.86 * s * scale)),
        (ox + int(0.22 * s * scale), oy + int(0.86 * s * scale)),
        (ox + int(0.22 * s * scale), oy + int(0.46 * s * scale)),
        (ox + int(0.08 * s * scale), oy + int(0.46 * s * scale)),
        (ox + int(0.08 * s * scale), oy + int(0.40 * s * scale)),
    ]
    d.line(house + [house[0]], fill=GOLD, width=w, joint="curve")
    # Round joints: circles at every vertex hide the miter notches PIL leaves
    # where thick lines meet at an angle.
    for (x, y) in house:
        d.ellipse([x - w // 2, y - w // 2, x + w // 2, y + w // 2], fill=GOLD)
    # Door.
    d.rounded_rectangle(
        [ox + int(0.42 * s * scale), oy + int(0.60 * s * scale),
         ox + int(0.58 * s * scale), oy + int(0.86 * s * scale)],
        radius=int(0.03 * s * scale), outline=GOLD, width=max(2, w // 2),
    )
    draw_trowel(d, s, ox + int(0.02 * s * scale), oy + int(0.06 * s * scale), scale * 0.9)


def master_icon() -> Image.Image:
    img = rounded_bg(MASTER)
    draw_house_trowel(img, MASTER, 0, 0, 1.0)
    return img


def maskable_icon() -> Image.Image:
    """Full-bleed navy; the mark shrunk into the 80% safe zone."""
    img = Image.new("RGBA", (MASTER, MASTER), NAVY)
    d = ImageDraw.Draw(img)
    # Subtle grid across the full bleed.
    step = MASTER // 10
    for i in range(1, 10):
        p = i * step
        d.line([(p, 0), (p, MASTER)], fill=NAVY_GRID, width=4)
        d.line([(0, p), (MASTER, p)], fill=NAVY_GRID, width=4)
    draw_house_trowel(img, MASTER, 0, 0, 0.72)
    return img


def splash(width: int, height: int) -> Image.Image:
    """iOS launch screen: navy, centered mark, gold wordmark below."""
    img = Image.new("RGBA", (width, height), NAVY)
    d = ImageDraw.Draw(img)
    step = width // 12
    for i in range(1, 12):
        p = i * step
        d.line([(p, 0), (p, height)], fill=NAVY_GRID, width=2)
    # Centered icon (the rounded mark) at ~30% of width.
    icon_size = int(width * 0.30)
    mark = master_icon().resize((icon_size, icon_size), Image.LANCZOS)
    img.paste(mark, ((width - icon_size) // 2, int(height * 0.34)), mark)
    # Wordmark in the bundled Noto Sans (local, CSP-clean).
    font = ImageFont.truetype(str(NOTO_BOLD), int(width * 0.075))
    text = "SmetaMaster"
    box = d.textbbox((0, 0), text, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    d.text(((width - tw) / 2 - box[0], int(height * 0.34) + icon_size + int(height * 0.04) - box[1]),
           text, font=font, fill=CREAM)
    return img


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    master = master_icon()
    for size, name in [(512, "icon-512.png"), (192, "icon-192.png"),
                       (180, "apple-touch-icon.png"), (48, "favicon-48.png")]:
        master.resize((size, size), Image.LANCZOS).save(OUT / name)
    maskable = maskable_icon()
    for size, name in [(512, "icon-maskable-512.png"), (192, "icon-maskable-192.png")]:
        maskable.resize((size, size), Image.LANCZOS).save(OUT / name)
    splash(1170, 2532).save(OUT / "splash-1170x2532.png")
    splash(1290, 2796).save(OUT / "splash-1290x2796.png")
    print(f"icons written to {OUT}")


if __name__ == "__main__":
    main()
