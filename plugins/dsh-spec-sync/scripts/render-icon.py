"""Rasterise icon.svg geometry to a 180x180 PNG without an SVG renderer.

viewBox 36x36; shapes mirror the SVG source:
  background   rounded rect (2,2) 32x32 r8   fill #1f6f8b
  two arcs     sync arrows, stroke #ffffff 2.6
  centre card  rect (15.4,15.2) 5.2x6.6 r1.2 fill #ffffff @0.9
"""
from PIL import Image, ImageDraw

OUT_SIZE = 180
SUPERSAMPLE = 4
CANVAS = OUT_SIZE * SUPERSAMPLE
S = CANVAS / 36.0


def box(x, y, w, h):
    x0, y0 = x * S, y * S
    return [x0, y0, x0 + w * S, y0 + h * S]


def arc(cx, cy, r, start, end, wid):
    rr = r * S
    d.arc(
        [cx * S - rr, cy * S - rr, cx * S + rr, cy * S + rr],
        start=start,
        end=end,
        fill=(255, 255, 255, 255),
        width=round(wid * S),
    )


img = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# background
d.rounded_rectangle(box(2, 2, 32, 32), radius=8 * S, fill=(0x1F, 0x6F, 0x8B, 255))

# upper arc: from 180deg to 330deg around centre (18,18)
arc(18, 18, 7.5, 180, 330, 2.6)
# lower arc: complementary half
arc(18, 18, 7.5, 0, 150, 2.6)

# arrow heads (triangles) near the arc ends
d.polygon([(24.4 * S, 8.2 * S), (24.4 * S, 12.8 * S), (20.6 * S, 10.5 * S)], fill=(255, 255, 255, 255))
d.polygon([(11.6 * S, 27.8 * S), (11.6 * S, 23.2 * S), (15.4 * S, 25.5 * S)], fill=(255, 255, 255, 255))

# centre card
d.rounded_rectangle(box(15.4, 15.2, 5.2, 6.6), radius=1.2 * S, fill=(255, 255, 255, round(255 * 0.9)))

img = img.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS)
img.save("assets/icon-180.png")
print("wrote assets/icon-180.png", img.size)