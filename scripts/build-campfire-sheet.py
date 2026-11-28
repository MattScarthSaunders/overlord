"""Build the campfire sprite sheet.

Writes src/assets/campfire/sheet.png + sheet.json (Aseprite-style JSON, same
shape as the hut / goblin sheets) with four clips:

  * roaring : big crackling fire with sparks       (threads active / thinking)
  * small   : low, lazy flames                      (threads idle)
  * smoking : glowing embers, wisps of smoke        (threads sleeping)
  * charcoal: cold black logs and ash               (only dead threads)

Every frame shares the same stone ring + log pile so the clips swap cleanly.
Goblins are not baked in here; the presenter places them from the goblin sheet.

Shapes are laid out in 48x56 "art" units but sampled at RES pixels per unit,
so the PNG is RES times larger than the frames in the JSON (which stay in art
units: the app draws the sheet at its art size and the extra pixels show up as
finer detail).

    python3 scripts/build-campfire-sheet.py
"""

import json
import math
import random
import sys
from pathlib import Path

from PIL import Image

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/campfire'
RES = 2
FW, FH = 48, 56            # art units (what the JSON and the app use)
PW, PH = FW * RES, FH * RES
CX = 24                    # fire centre column
BASE = 48                  # flame base row
COLS = 6

PAL = {
    'S': (112, 116, 120),   # stone
    's': (78, 80, 86),      # stone shade
    'h': (150, 154, 156),   # stone highlight
    'H': (180, 182, 182),   # stone top glint
    'x': (44, 44, 50),      # stone underside
    'v': (96, 100, 104),    # stone fleck
    'L': (122, 78, 40),     # log bark
    'l': (84, 52, 28),      # log shade
    'n': (58, 36, 22),      # log underside / knot
    'm': (156, 106, 60),    # log top
    'r': (204, 160, 104),   # log cut end
    'q': (164, 118, 70),    # cut end ring
    'u': (120, 82, 46),     # cut end rim
    'C': (40, 36, 38),      # charcoal
    'c': (66, 60, 60),      # charcoal light
    'a': (124, 120, 116),   # ash
    'E': (220, 74, 32),     # ember
    'e': (132, 38, 26),     # ember dim
    'F': (255, 170, 60),    # ember hot
    'W': (255, 250, 222),   # flame core
    'P': (255, 238, 150),   # flame pale
    'Y': (255, 214, 84),    # flame yellow
    'o': (252, 176, 60),    # flame amber
    'O': (246, 136, 40),    # flame orange
    'R': (220, 74, 30),     # flame red
    'D': (140, 36, 28),     # flame tip dark red
    'K': (255, 236, 150),   # spark
    'k': (255, 176, 80),    # spark cooling
    'g': (140, 140, 142),   # smoke
    'G': (186, 186, 184),   # smoke light
}
FLAME_ORDER = 'DROoYPW'

# Stone ring (front half only; the back stones hide behind the logs).
STONES = [
    (8, 50, 4, 3), (13, 52, 4, 3), (19, 53, 4, 3), (25, 53, 4, 3),
    (31, 52, 4, 3), (36, 50, 4, 3), (11, 47, 3, 2), (34, 47, 3, 2),
]


class Frame:
    def __init__(self):
        self.px = {}

    def put(self, X, Y, c):
        """Plot one PNG pixel."""
        X, Y = int(X), int(Y)
        if 0 <= X < PW and 0 <= Y < PH:
            self.px[(X, Y)] = c

    def get(self, X, Y):
        return self.px.get((int(X), int(Y)))

    def dot(self, x, y, c, size=1):
        """A size x size pixel dot at art position (x, y)."""
        X, Y = int(round(x * RES)), int(round(y * RES))
        for dy in range(size):
            for dx in range(size):
                self.put(X + dx, Y + dy, c)


def stone(f, x, y, w, h, seed):
    rng = random.Random(seed)
    x0, y0, x1, y1 = x * RES, y * RES, (x + w) * RES, (y + h) * RES
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rx, ry = (x1 - x0) / 2, (y1 - y0) / 2
    for Y in range(y0, y1):
        for X in range(x0, x1):
            dx, dy = (X + 0.5 - cx) / rx, (Y + 0.5 - cy) / ry
            d = abs(dx) ** 3 + abs(dy) ** 3
            if d > 1:
                continue
            light = -dx * 0.55 - dy
            if dy > 0.55 or (d > 0.7 and dy > 0.15):
                c = 'x'
            elif light < -0.35:
                c = 's'
            elif light > 0.75:
                c = 'H'
            elif light > 0.25:
                c = 'h'
            else:
                c = 'S'
            if c in 'Sh' and rng.random() < 0.08:
                c = 'v'
            f.put(X, Y, c)


def stones(f):
    for i, s in enumerate(STONES):
        stone(f, *s, seed=i)


def log(f, x0, y0, x1, y1, thick, burnt=False, rng=None, cut=True):
    """Shaded log: fill every pixel within thick/2 of the segment (art units)."""
    rng = rng or random.Random(0)
    vx, vy = x1 - x0, y1 - y0
    L2 = vx * vx + vy * vy
    L = math.sqrt(L2)
    nx, ny = -vy / L, vx / L
    if ny > 0:
        nx, ny = -nx, -ny          # normal points up (towards the light)
    rad = thick / 2
    px = 1 / RES
    knots = [rng.uniform(2, L - 2) for _ in range(max(1, int(L / 10)))]
    for Y in range(int((min(y0, y1) - rad - 1) * RES), int((max(y0, y1) + rad + 2) * RES)):
        for X in range(int((min(x0, x1) - rad - 1) * RES), int((max(x0, x1) + rad + 2) * RES)):
            x, y = (X + 0.5) / RES, (Y + 0.5) / RES
            t = ((x - x0) * vx + (y - y0) * vy) / L2
            if t < 0 or t > 1:
                continue
            side = (x - (x0 + vx * t)) * nx + (y - (y0 + vy * t)) * ny
            if abs(side) > rad:
                continue
            along = t * L
            if burnt:
                c = 'c' if side > rad - px * 1.5 else 'C'
                if rng.random() < 0.07:
                    c = 'a'
            else:
                wave = math.sin(along * 1.3 + side * 4.0)
                if side > rad - px * 1.5:
                    c = 'm'
                elif side < -rad + px * 1.5:
                    c = 'n'
                elif side < -rad + 1.0:
                    c = 'l'
                else:
                    c = 'l' if abs(wave) < 0.2 else 'L'
                if any(abs(along - k) < px * 1.2 and abs(side) < rad * 0.5 for k in knots):
                    c = 'n'
            f.put(X, Y, c)
    if not cut:
        return
    for end_x, end_y in ((x0, y0), (x1, y1)):
        for Y in range(int((end_y - rad) * RES) - 1, int((end_y + rad) * RES) + 2):
            for X in range(int((end_x - rad * 0.8) * RES) - 1, int((end_x + rad * 0.8) * RES) + 2):
                dx = ((X + 0.5) / RES - end_x) / (rad * 0.8)
                dy = ((Y + 0.5) / RES - end_y) / rad
                d = math.hypot(dx, dy)
                if d > 1:
                    continue
                if burnt:
                    c = 'c' if d < 0.6 else 'C'
                else:
                    c = 'u' if d > 0.75 else ('q' if d > 0.4 or d < 0.15 else 'r')
                f.put(X, Y, c)


def logs(f, burnt=False):
    rng = random.Random(3)
    # Two logs leaning into the centre, plus one lying across the front.
    log(f, 13.5, 49.5, 29, 42.5, 2.6, burnt, rng, cut=False)
    log(f, 34.5, 49.5, 19, 42.5, 2.6, burnt, rng, cut=False)
    log(f, 14, 50.5, 34, 50.5, 3, burnt, rng)
    if burnt:
        for x, y in [(17, 49), (22, 50), (27, 49), (30, 50), (20, 46), (27, 46), (24.5, 48.5)]:
            f.dot(x, y, 'a')
        for i in range(36):
            f.dot(15 + i * 0.5, 52 + (0.5 if i % 3 == 0 else 0), 'a')


def embers(f, rng, n, bright):
    for _ in range(n):
        x = rng.uniform(16, 32)
        y = rng.uniform(46, 50)
        f.dot(x, y, 'E' if rng.random() < bright else 'e', 1 if rng.random() < 0.5 else 2)
        if rng.random() < bright * 0.4:
            f.dot(x + 0.5, y, 'F')


def flame_colour(r, t):
    if r < 0.28 and t < 0.38:
        return 'W'
    if r < 0.4 and t < 0.55:
        return 'P'
    if r < 0.55 and t < 0.7:
        return 'Y'
    if r < 0.68:
        return 'o'
    if r < 0.8:
        return 'O'
    if r < 0.93:
        return 'R'
    return 'D'


def paint_flame(f, X, Y, col):
    cur = f.get(X, Y)
    if cur and cur in FLAME_ORDER and FLAME_ORDER.index(cur) > FLAME_ORDER.index(col):
        return
    f.put(X, Y, col)


def flame(f, phase, height, width, rng):
    """Flickering flame column profile centred on CX, base at BASE."""
    half = width / 2
    for X in range(int((CX - half - 1) * RES), int((CX + half + 1) * RES) + 1):
        dx = (X + 0.5) / RES - (CX + 0.5)
        t = abs(dx) / (half + 0.5)
        if t > 1:
            continue
        # Teardrop profile plus a flicker that moves with phase.
        wobble = math.sin(phase * 1.7 + dx * 0.9) * 0.18 + math.sin(phase * 2.9 - dx * 1.6) * 0.12
        h = height * (1 - t ** 1.6) * (1 + wobble)
        if abs(dx) <= 1:
            h *= 1.08
        rows = max(1, int(h * RES))
        for k in range(rows):
            paint_flame(f, X, (BASE + 1) * RES - 1 - k, flame_colour(k / rows, t))
    # Detached tongues licking upward.
    for _ in range(int(height / 6)):
        x = CX + 0.5 + rng.uniform(-half * 0.6, half * 0.6)
        top = BASE - height * (0.8 + rng.random() * 0.35)
        length = rng.randint(2, 4) * RES
        for k in range(length):
            col = 'D' if k < 1 else ('R' if k < length // 2 else 'O')
            for dx in range(1 if k < 2 else 2):
                paint_flame(f, int(x * RES) + dx, int(top * RES) + k, col)


def sparks(f, rng, n, top):
    for _ in range(n):
        x, y = CX + rng.uniform(-10, 10), rng.uniform(top, top + 12)
        f.dot(x, y, 'K', 2 if rng.random() < 0.3 else 1)
        f.dot(x, y + 0.5 + (0.5 if rng.random() < 0.5 else 0), 'k')


def smoke(f, phase):
    """A lazy wavy plume curling up from the embers, scrolling with phase."""
    for Y in range(45 * RES, 8 * RES, -1):
        rise = 45 - Y / RES
        sway = math.sin((rise + phase * 2.2) / 4.5) * (1 + rise / 14)
        x = CX + sway + rise / 10
        # Break the column into drifting puffs.
        if math.sin((rise - phase * 2.2) / 2.6) < -0.55:
            continue
        shade = 'G' if rise < 20 else 'g'
        wide = 2 if rise < 16 else (1.5 if rise < 28 else 1)
        X0 = int(round(x * RES))
        n = int(wide * RES)
        for i in range(n):
            f.put(X0 + i, Y, 'g' if (i == n - 1 and n > 2) else shade)


def render(frames):
    rows = math.ceil(len(frames) / COLS)
    sheet = Image.new('RGBA', (COLS * PW, rows * PH), (0, 0, 0, 0))
    px = sheet.load()
    for i, f in enumerate(frames):
        ox, oy = (i % COLS) * PW, (i // COLS) * PH
        for (x, y), c in f.px.items():
            px[ox + x, oy + y] = PAL[c] + (255,)
    return sheet, rows


def build():
    rng = random.Random(7)
    clips = []   # (name, [Frame], duration)

    roaring = []
    for i in range(6):
        f = Frame()
        logs(f)
        flame(f, i * 1.05, 27 + (i % 3) * 3, 19, rng)
        embers(f, rng, 10, 0.8)
        sparks(f, rng, 5, 6)
        stones(f)
        roaring.append(f)
    clips.append(('roaring', roaring, 90))

    small = []
    for i in range(4):
        f = Frame()
        logs(f)
        flame(f, i * 1.5, 12 + (i % 2) * 2, 9, rng)
        embers(f, rng, 7, 0.6)
        stones(f)
        small.append(f)
    clips.append(('small', small, 160))

    smoking = []
    for i in range(8):
        f = Frame()
        logs(f)
        embers(f, random.Random(11 + i % 3), 12, 0.5)
        smoke(f, i)
        stones(f)
        smoking.append(f)
    clips.append(('smoking', smoking, 220))

    f = Frame()
    logs(f, burnt=True)
    stones(f)
    clips.append(('charcoal', [f], 1000))

    frames = [fr for _, frs, _ in clips for fr in frs]
    sheet, rows = render(frames)
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / 'sheet.png', optimize=True)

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
            'size': {'w': COLS * FW, 'h': rows * FH},
            'pixelScale': RES,
            'frameTags': tags,
        },
    }
    (OUT / 'sheet.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(f'wrote {OUT / "sheet.png"} ({sheet.width}x{sheet.height} px, {len(frames)} frames at {RES}x)')


if __name__ == '__main__':
    build()
