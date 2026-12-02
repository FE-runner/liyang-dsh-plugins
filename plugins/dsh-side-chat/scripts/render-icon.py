"""Rasterise icon.svg geometry to PNG without an SVG renderer.

viewBox 36x36; shapes copied from the SVG source:
  main panel   rect (4,9) 17x18  r3    fill #4b6b8f @0.85
  side panel   rect (23.5,11.5) 8.5x15 r2.5 fill #2e9e7a
  white bars   inside both panels, matching the SVG rects
"""
from PIL import Image, ImageDraw

OUT_SIZE = 180
SUPERSAMPLE = 4
CANVAS = OUT_SIZE * SUPERSAMPLE          # 720
S = CANVAS / 36.0                        # 20 px per svg unit


def pt(x, y):
    return (x * S, y * S)


def box(x, y, w, h):
    x0, y0 = pt(x, y)
    return [x0, y0, x0 + w * S, y0 + h * S]


img = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 1. main conversation panel
d.rounded_rectangle(box(4, 9, 17, 18), radius=3 * S, fill=(0x4B, 0x6B, 0x8F, round(255 * 0.85)))

# 2. side chat panel in the accent colour
d.rounded_rectangle(box(23.5, 11.5, 8.5, 15), radius=2.5 * S, fill=(0x2E, 0x9E, 0x7A, 255))

# 3. white message bars
d.rounded_rectangle(box(8, 14, 9, 1.8), radius=0.9 * S, fill=(255, 255, 255, 255))
d.rounded_rectangle(box(8, 18.4, 6.5, 1.8), radius=0.9 * S, fill=(255, 255, 255, round(255 * 0.75)))
d.rounded_rectangle(box(25.8, 15, 3.9, 1.5), radius=0.75 * S, fill=(255, 255, 255, 255))
d.rounded_rectangle(box(25.8, 18.4, 2.8, 1.5), radius=0.75 * S, fill=(255, 255, 255, round(255 * 0.8)))

img.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS).save("assets/icon-180.png")
print("wrote assets/icon-180.png")