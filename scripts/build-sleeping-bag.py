"""Draws the goblins' sleeping bag (an unlock): an overlay for the 'sleeping'
frames of the goblin sheet, at the sheet's 2x scale (128x128, one frame).

    uv run --with pillow python scripts/build-sleeping-bag.py

Writes src/assets/goblin-scout/sleeping-bag.png. The sleeping goblin lies
feet-left, head-right; the bag covers its feet and tunic, its collar tucked
under the chin.
"""
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / 'src/assets/goblin-scout/sleeping-bag.png'

OUTLINE = (42, 18, 16, 255)
DARK = (110, 36, 23, 255)
BASE = (156, 58, 38, 255)
LIGHT = (194, 87, 58, 255)
SHINE = (222, 128, 92, 255)
COLLAR = (232, 217, 176, 255)
COLLAR_DARK = (184, 160, 118, 255)

LEFT, RIGHT = 31, 56      # x span (2x px)
BOTTOM = 80               # resting on the ground line


def top_at(x):
    """The bag's top edge: a rounded foot end, then a gentle hump over the body."""
    if x < LEFT + 5:
        # Rounded foot end.
        return 74 - (x - LEFT) - (1 if x - LEFT >= 3 else 0) + 3
    return 69 if 38 <= x <= 50 else 70


def build():
    img = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    px = img.load()
    for x in range(LEFT, RIGHT + 1):
        top = top_at(x)
        for y in range(top, BOTTOM + 1):
            px[x, y] = BASE
        # Shading: light along the top, dark along the bottom.
        px[x, top + 1] = SHINE if 36 <= x <= 48 else LIGHT
        px[x, top + 2] = LIGHT
        for y in range(BOTTOM - 2, BOTTOM + 1):
            px[x, y] = DARK
    # Quilted seams across the bag.
    for seam in (37, 43, 49):
        for y in range(top_at(seam) + 2, BOTTOM - 1):
            px[seam, y] = DARK
    # The collar under the chin.
    for x in (RIGHT - 2, RIGHT - 1):
        for y in range(top_at(x), BOTTOM + 1):
            px[x, y] = COLLAR if x == RIGHT - 2 else COLLAR_DARK
    # Outline: any empty pixel next to the bag.
    filled = {(x, y) for x in range(128) for y in range(128) if px[x, y][3]}
    for x, y in filled:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if (nx, ny) not in filled and 0 <= nx < 128 and 0 <= ny < 128 and ny <= BOTTOM + 1:
                px[nx, ny] = OUTLINE
    img.save(OUT)
    print(f'wrote {OUT}')


if __name__ == '__main__':
    build()
