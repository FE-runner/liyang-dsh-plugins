"""Rasterise icon.svg geometry to PNG without an SVG renderer.

viewBox 36x36; shapes copied from the SVG source:
  circle (14,18) r9  fill #4b6b8f @0.85
  circle (23,18) r9  stroke #2e9e7a width 2.4
  polyline (14.2,18.4)->(16.8,21)->(22,15) stroke #fff width 2.2, round caps
"""
from PIL import Image, ImageDraw

OUT_SIZE = 180
SUPERSAMPLE = 4
CANVAS = OUT_SIZE * SUPERSAMPLE          # 720
S = CANVAS / 36.0                        # 20 px per svg unit

def pt(x, y):
    return (x * S, y * S)

img = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 1. filled circle, 85% opacity
fill = (0x4B, 0x6B, 0x8F, round(255 * 0.85))
cx, cy, r = pt(14, 18)[0], pt(14, 18)[1], 9 * S
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill)

# 2. outlined ring: SVG strokes centred on the path, so widen the bbox by half the stroke
stroke = round(2.4 * S)
cx2, cy2 = pt(23, 18)
rr = 9 * S + stroke / 2
d.ellipse([cx2 - rr, cy2 - rr, cx2 + rr, cy2 + rr], outline=(0x2E, 0x9E, 0x7A, 255), width=stroke)

# 3. check mark with round caps
w = round(2.2 * S)
pts = [pt(14.2, 18.4), pt(16.8, 21.0), pt(22.0, 15.0)]
d.line(pts, fill=(255, 255, 255, 255), width=w, joint="curve")
for p in pts:                            # emulate round line caps/joins
    d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill=(255, 255, 255, 255))

img.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS).save("assets/icon-180.png")
print("wrote assets/icon-180.png")