"""Trace a photo of a statue (light stone on a black background) into the
overlord statue's base pixels: src/components/overlord/statueTrace.ts.

    uv run --with pillow --with numpy python scripts/trace-statue.py <photo> [preview.png]

The crop and the plinth cut below suit the reference photo (a classical
statue, pointing arm raised: 443x693, plinth from y 598). OverlordStatue.vue
draws this, then paints the goblin over it: head, ears, crown, scarf, sceptre.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

src = sys.argv[1]
preview = sys.argv[2] if len(sys.argv) > 2 else None
out = Path(__file__).resolve().parent.parent / 'src/components/overlord/statueTrace.ts'

im = Image.open(src).convert('L')
# A light blur against JPEG noise, then sharpened so the carving shows.
lum = np.asarray(im.filter(ImageFilter.GaussianBlur(0.6)).filter(ImageFilter.UnsharpMask(radius=2, percent=120, threshold=2))).astype(float)
raw = np.asarray(im).astype(float)
H, W = lum.shape
mask = raw > 40
# Below the plinth's top edge keep only the feet.
ys, xs = np.mgrid[0:H, 0:W]
feet = ((xs > 205) & (xs < 272)) | ((xs > 312) & (xs < 372))
mask[(ys >= 598) & ~feet] = False
mask[ys > 634] = False

y0, y1, x0, x1 = 27, 635, 16, 411
# Traced at twice the statue's art resolution (DETAIL): OverlordStatue.vue
# draws these pixels half size, so he stays the same size, just finer.
DETAIL = 2
scale = 112 * DETAIL / (y1 - y0)
pad_top, pad_left = 14 * DETAIL, 6 * DETAIL
aw, ah = 90 * DETAIL, 128 * DETAIL

alpha = np.zeros((ah, aw)); tone = np.zeros((ah, aw)); cnt = np.zeros((ah, aw))
for y in range(y0, y1):
    ay = int((y - y0) * scale) + pad_top
    for x in range(x0, x1):
        ax = int((x - x0) * scale) + pad_left
        cnt[ay, ax] += 1
        if mask[y, x]:
            alpha[ay, ax] += 1
            tone[ay, ax] += lum[y, x]
filled = (cnt > 0) & (alpha / np.maximum(cnt, 1) > 0.45)
t = np.where(filled, tone / np.maximum(alpha, 1), 0)
vals = t[filled]
lo, hi = np.percentile(vals, 5), np.percentile(vals, 97)
# Stone shades 0 (deep shadow) to 5.
levels = np.clip(((t - lo) / (hi - lo) * 6).astype(int), 0, 5)

# Tidy speckle: a pixel unlike all four neighbours takes their middle shade.
for _ in range(1):
    tidy = levels.copy()
    for y in range(1, ah - 1):
        for x in range(1, aw - 1):
            if not filled[y, x]:
                continue
            around = [levels[y + dy, x + dx] for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)) if filled[y + dy, x + dx]]
            if len(around) >= 3 and all(v != levels[y, x] for v in around):
                tidy[y, x] = sorted(around)[len(around) // 2]
    levels = tidy
# Drop lone pixels.
for y in range(1, ah - 1):
    for x in range(1, aw - 1):
        if filled[y, x] and sum(filled[y + dy, x + dx] for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0))) <= 1:
            filled[y, x] = False

rows = [''.join(str(levels[y, x]) if filled[y, x] else '.' for x in range(aw)) for y in range(ah)]
body = '\n'.join(f"    '{r}'," for r in rows)
out.write_text(f"""// Made by scripts/trace-statue.py from a photo of a classical statue: one
// row per pixel row, a stone shade (0 dark to 5 light) or '.' for clear.
// `detail` pixels make one of the statue's art pixels (it's finer than the
// rest of the art). OverlordStatue.vue paints the crown and scarf over it.
export const statueTraceSize = {{ width: {aw}, height: {ah}, detail: {DETAIL} }};

export const statueTrace: readonly string[] = [
{body}
];
""")
print('wrote', out)

if preview:
    stone = ['#3f403c', '#5c5d57', '#7b7c74', '#9b9b91', '#bdbcb0', '#d6d4c8']
    img = Image.new('RGB', (aw, ah), (35, 45, 32))
    for y, r in enumerate(rows):
        for x, ch in enumerate(r):
            if ch != '.':
                img.putpixel((x, y), tuple(int(stone[int(ch)][i:i + 2], 16) for i in (1, 3, 5)))
    img.resize((aw * 5, ah * 5), Image.NEAREST).save(preview)
