"""Build the campfire sprite sheet.

Writes src/assets/campfire/sheet.png + sheet.json (Aseprite-style JSON, same
shape as the hut / goblin sheets) with four clips:

  * roaring : big crackling fire with sparks       (threads active / thinking)
  * small   : low, lazy flames                      (threads idle)
  * smoking : glowing embers, wisps of smoke        (threads sleeping)
  * charcoal: cold black logs and ash               (only dead threads)

Every frame shares the same stone ring + log pile so the clips swap cleanly.
Goblins are not baked in here; the presenter places them from the goblin sheet.

    python3 scripts/build-campfire-sheet.py
"""

import json
import math
import random
import sys
from pathlib import Path

from PIL import Image

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/campfire'
FW, FH = 48, 56
CX = 24          # fire centre column
GROUND = 51      # last row of the log pile
COLS = 6

PAL = {
    'S': (112, 116, 120),   # stone
    's': (78, 80, 86),      # stone shade
    'h': (150, 154, 156),   # stone highlight
    'L': (122, 78, 40),     # log bark
    'l': (84, 52, 28),      # log shade
    'r': (196, 150, 96),    # log cut end
    'C': (40, 36, 38),      # charcoal
    'c': (66, 60, 60),      # charcoal light
    'a': (124, 120, 116),   # ash
    'E': (204, 62, 30),     # ember
    'e': (132, 38, 26),     # ember dim
    'W': (255, 248, 210),   # flame core
    'Y': (255, 214, 84),    # flame yellow
    'O': (246, 136, 40),    # flame orange
    'R': (214, 64, 30),     # flame red
    'D': (140, 36, 28),     # flame tip dark red
    'K': (255, 236, 150),   # spark
    'g': (150, 150, 150),   # smoke
    'G': (190, 190, 188),   # smoke light
}

# Stone ring (front half only; the back stones hide behind the logs).
STONES = [
    (8, 50, 4, 3), (13, 52, 4, 3), (19, 53, 4, 3), (25, 53, 4, 3),
    (31, 52, 4, 3), (36, 50, 4, 3), (11, 47, 3, 2), (34, 47, 3, 2),
]


class Frame:
    def __init__(self):
        self.px = {}

    def put(self, x, y, c):
        if 0 <= x < FW and 0 <= y < FH:
            self.px[(x, y)] = c

    def rect(self, x, y, w, h, c):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                self.put(xx, yy, c)

    def line(self, x0, y0, x1, y1, c):
        steps = max(abs(x1 - x0), abs(y1 - y0), 1)
        for i in range(steps + 1):
            self.put(round(x0 + (x1 - x0) * i / steps), round(y0 + (y1 - y0) * i / steps), c)


def stones(f):
    for x, y, w, h in STONES:
        f.rect(x, y, w, h, 'S')
        f.rect(x, y + h - 1, w, 1, 's')
        f.put(x, y, 'h')


def logs(f, burnt=False):
    bark, shade, end = ('C', 'C', 'c') if burnt else ('L', 'l', 'r')
    # Two crossed logs leaning into the centre, plus one lying across the front.
    for i in range(3):
        f.line(13, 50 - i, 29, 43 - i, bark if i else shade)
        f.line(35, 50 - i, 19, 43 - i, bark if i else shade)
    f.rect(14, 49, 20, 3, bark)
    f.rect(14, 51, 20, 1, shade)
    f.rect(13, 49, 2, 3, end)
    f.rect(33, 49, 2, 3, end)
    if burnt:
        for x, y in [(17, 49), (22, 50), (27, 49), (30, 50), (20, 46), (27, 46)]:
            f.put(x, y, 'a')
        f.rect(15, 52, 18, 1, 'a')
        f.put(14, 52, 'c')
        f.put(33, 52, 'c')


def embers(f, rng, n, bright):
    for _ in range(n):
        x = rng.randint(16, 32)
        y = rng.randint(46, 50)
        f.put(x, y, 'E' if rng.random() < bright else 'e')


def flame(f, phase, height, width, rng):
    """Draw a flickering flame column profile centred on CX, base at y=48."""
    base = 48
    half = width / 2
    for dx in range(-int(half) - 1, int(half) + 2):
        t = abs(dx) / (half + 0.5)
        if t > 1:
            continue
        # Teardrop profile plus per-column flicker that moves with phase.
        wobble = math.sin(phase * 1.7 + dx * 0.9) * 0.18 + math.sin(phase * 2.9 - dx * 1.6) * 0.12
        h = height * (1 - t ** 1.6) * (1 + wobble)
        if abs(dx) <= 1:
            h *= 1.08
        h = max(1, int(h))
        for k in range(h):
            y = base - k
            rel = k / h
            if rel < 0.35 and t < 0.45:
                c = 'W'
            elif rel < 0.55 and t < 0.7:
                c = 'Y'
            elif rel < 0.8:
                c = 'O'
            elif rel < 0.94:
                c = 'R'
            else:
                c = 'D'
            f.put(CX + dx, y, c)
    # Detached tongues licking upward.
    for _ in range(int(height / 6)):
        x = CX + rng.randint(-int(half * 0.6), int(half * 0.6))
        top = base - int(height * (0.8 + rng.random() * 0.35))
        for y in range(top, top + rng.randint(2, 4)):
            f.put(x, y, 'O' if y > top else 'R')


def sparks(f, rng, n, top):
    for _ in range(n):
        f.put(CX + rng.randint(-10, 10), rng.randint(top, top + 12), 'K')


def smoke(f, phase, rng):
    """A lazy wavy plume curling up from the embers, scrolling with phase."""
    for y in range(45, 8, -1):
        rise = 45 - y
        sway = math.sin((rise + phase * 2.2) / 4.5) * (1 + rise / 14)
        x = CX + int(round(sway + rise / 10))
        # Break the column into drifting puffs.
        if math.sin((rise - phase * 2.2) / 2.6) < -0.55:
            continue
        shade = 'G' if rise < 20 else 'g'
        f.put(x, y, shade)
        if rise < 16 or (rise < 28 and (rise + phase) % 3):
            f.put(x + 1, y, shade)


def render(frames):
    sheet = Image.new('RGBA', (COLS * FW, math.ceil(len(frames) / COLS) * FH), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        ox, oy = (i % COLS) * FW, (i // COLS) * FH
        for (x, y), c in f.px.items():
            sheet.putpixel((ox + x, oy + y), PAL[c] + (255,))
    return sheet


def build():
    rng = random.Random(7)
    clips = []   # (name, [Frame], duration)

    roaring = []
    for i in range(6):
        f = Frame()
        logs(f)
        flame(f, i * 1.05, 27 + (i % 3) * 3, 19, rng)
        embers(f, rng, 6, 0.8)
        sparks(f, rng, 4, 6)
        stones(f)
        roaring.append(f)
    clips.append(('roaring', roaring, 90))

    small = []
    for i in range(4):
        f = Frame()
        logs(f)
        flame(f, i * 1.5, 12 + (i % 2) * 2, 9, rng)
        embers(f, rng, 4, 0.6)
        stones(f)
        small.append(f)
    clips.append(('small', small, 160))

    smoking = []
    for i in range(8):
        f = Frame()
        logs(f)
        embers(f, random.Random(11 + i % 3), 7, 0.5)
        smoke(f, i, rng)
        stones(f)
        smoking.append(f)
    clips.append(('smoking', smoking, 220))

    f = Frame()
    logs(f, burnt=True)
    stones(f)
    clips.append(('charcoal', [f], 1000))

    frames = [fr for _, frs, _ in clips for fr in frs]
    sheet = render(frames)
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / 'sheet.png')

    meta_frames = {}
    tags = []
    index = 0
    for name, frs, duration in clips:
        start = index
        for j, _ in enumerate(frs):
            meta_frames[f'campfire #{name} {j}.aseprite'] = {
                'frame': {'x': (index % COLS) * FW, 'y': (index // COLS) * FH, 'w': FW, 'h': FH},
                'duration': duration,
            }
            index += 1
        tags.append({'name': name, 'from': start + 1, 'to': index, 'direction': 'forward'})
    meta = {
        'frames': meta_frames,
        'meta': {
            'app': 'scripts/build-campfire-sheet.py',
            'image': 'sheet.png',
            'size': {'w': sheet.width, 'h': sheet.height},
            'frameTags': tags,
        },
    }
    (OUT / 'sheet.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(f'wrote {OUT / "sheet.png"} ({sheet.width}x{sheet.height}, {len(frames)} frames)')


if __name__ == '__main__':
    build()
