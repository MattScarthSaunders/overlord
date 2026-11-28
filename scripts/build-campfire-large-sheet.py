"""Build the large campfire sheet used behind the goblins in the thread view.

Same four clips as the small sheet (roaring, small, smoking, charcoal), drawn
at 128x128 with more detail, as if we'd walked up to the workspace's fire.
Writes src/assets/campfire/sheet-large.png + sheet-large.json.

Shapes are laid out in 128x128 "art" units but sampled at RES pixels per
unit, so the PNG is RES times larger than the frames in the JSON (which stay
in art units: the app draws the sheet at its art size and the extra pixels
show up as finer detail).

    python3 scripts/build-campfire-large-sheet.py
"""

import json
import math
import random
import sys
from pathlib import Path

from PIL import Image

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/campfire'
RES = 2
FW, FH = 128, 128          # art units (what the JSON and the app use)
PW, PH = FW * RES, FH * RES  # pixels per frame in the PNG
CX = 64
BASE = 110
PAL = {
    # stones
    'S': (104, 108, 112), 's': (72, 74, 80), 'h': (146, 150, 152), 'H': (176, 178, 178), 'x': (40, 40, 46), 'v': (88, 92, 96),
    # logs
    'L': (118, 76, 40), 'l': (84, 52, 28), 'n': (58, 36, 22), 'm': (150, 102, 58), 'M': (178, 128, 76),
    'r': (210, 166, 110), 'q': (164, 118, 70), 'u': (128, 88, 50),
    # charcoal / ash
    'C': (34, 30, 32), 'c': (58, 52, 52), 'a': (120, 116, 112), 'A': (156, 152, 146),
    # embers
    'E': (236, 92, 34), 'e': (148, 44, 28), 'F': (255, 170, 60),
    # flame
    'W': (255, 250, 222), 'P': (255, 238, 150), 'Y': (255, 216, 88), 'o': (252, 180, 64), 'O': (246, 140, 40),
    'R': (226, 84, 32), 'Q': (196, 56, 30), 'D': (140, 36, 28),
    # sparks
    'K': (255, 240, 170), 'k': (255, 176, 80),
    # smoke
    'g': (116, 118, 122), 'G': (160, 162, 162), 'w': (198, 198, 194),
}
# Flame colours, coolest first: a brighter band never gets painted over by a darker one.
FLAME_ORDER = 'DQROoYPW'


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


def stone(f, x, y, w, h, back=False, seed=0):
    rng = random.Random(seed * 31 + x * 7 + y)
    x0, y0, x1, y1 = x * RES, y * RES, (x + w) * RES, (y + h) * RES
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rx, ry = (x1 - x0) / 2, (y1 - y0) / 2
    for Y in range(y0, y1):
        for X in range(x0, x1):
            # rounded box: superellipse
            dx, dy = (X + 0.5 - cx) / rx, (Y + 0.5 - cy) / ry
            d = abs(dx) ** 3 + abs(dy) ** 3
            if d > 1:
                continue
            edge = d > 0.72
            if back:
                c = 'x' if (dy > 0.45 or (edge and dx > 0)) else ('s' if dy > -0.2 or dx > 0.3 else 'v')
            else:
                light = -dx * 0.55 - dy
                if dy > 0.62 or (edge and dy > 0.2):
                    c = 'x'
                elif light < -0.45:
                    c = 's'
                elif light > 0.75:
                    c = 'H'
                elif light > 0.3:
                    c = 'h'
                else:
                    c = 'S'
                if c in 'Sh' and rng.random() < 0.06:
                    c = 'v'
            f.put(X, Y, c)


FRONT_STONES = [(22, 108, 10, 7), (31, 112, 11, 7), (42, 115, 11, 7), (53, 116, 11, 7), (64, 116, 11, 7), (75, 115, 11, 7), (86, 112, 11, 7), (96, 108, 10, 7), (16, 103, 8, 6), (104, 103, 8, 6)]
BACK_STONES = [(24, 98, 8, 5), (34, 95, 8, 5), (45, 93, 8, 5), (57, 92, 8, 5), (69, 92, 8, 5), (80, 93, 8, 5), (91, 95, 8, 5), (100, 98, 8, 5)]


def log(f, x0, y0, x1, y1, thick, burnt=False, lit=0.0, rng=None):
    """Solid shaded log: fill every pixel within thick/2 of the segment (art units)."""
    rng = rng or random.Random(0)
    vx, vy = x1 - x0, y1 - y0
    L2 = vx * vx + vy * vy
    L = math.sqrt(L2)
    nx, ny = -vy / L, vx / L
    if ny > 0:
        nx, ny = -nx, -ny          # normal points up (towards the light)
    rad = thick / 2
    px = 1 / RES
    knots = [rng.random() * L for _ in range(int(L / 9))]
    for Y in range(int((min(y0, y1) - rad - 1) * RES), int((max(y0, y1) + rad + 2) * RES)):
        for X in range(int((min(x0, x1) - rad - 1) * RES), int((max(x0, x1) + rad + 2) * RES)):
            x, y = (X + 0.5) / RES, (Y + 0.5) / RES
            t = ((x - x0) * vx + (y - y0) * vy) / L2
            if t < 0 or t > 1:
                continue
            qx, qy = x0 + vx * t, y0 + vy * t
            side = (x - qx) * nx + (y - qy) * ny      # + towards the top edge
            if abs(side) > rad:
                continue
            along = t * L
            if burnt:
                c = 'c' if side > rad - 1.0 else 'C'
                if rng.random() < 0.05:
                    c = 'a'
                if side < -rad + px * 1.5:
                    c = 'C'
            else:
                # bark: lit top, dark underside, wavy grain lines along the log
                wave = math.sin(along * 0.9 + side * 3.1) + math.sin(along * 0.37 - side * 5.3)
                grain = abs(wave) < 0.22
                if side > rad - px * 1.5:
                    c = 'M'
                elif side > rad - 1.4:
                    c = 'm'
                elif side < -rad + px * 1.5:
                    c = 'n'
                elif side < -rad + 1.4:
                    c = 'l'
                else:
                    c = 'l' if grain else 'L'
                if any(abs(along - k) < 0.8 and abs(side) < rad * 0.55 for k in knots):
                    c = 'n'
                if lit and side > rad - 2 and rng.random() < lit:
                    c = 'E' if rng.random() < 0.5 else 'F'
            f.put(X, Y, c)
    # cut end at the near end (x0, y0): rings
    for Y in range(int((y0 - rad) * RES) - 1, int((y0 + rad) * RES) + 2):
        for X in range(int((x0 - rad) * RES) - 1, int((x0 + rad) * RES) + 2):
            d = math.hypot((X + 0.5) / RES - x0, (Y + 0.5) / RES - y0)
            if d > rad:
                continue
            if burnt:
                c = 'c' if d < rad - px * 1.5 else 'C'
            elif d > rad - px * 1.5:
                c = 'u'
            elif d > rad - 1.1:
                c = 'q'
            else:
                ring = int(d * RES * 0.9) % 2
                c = 'r' if ring == 0 else 'q'
                if d < px * 1.2:
                    c = 'u'
            f.put(X, Y, c)


def teepee(f, burnt=False, lit=0.0, seed=3):
    rng = random.Random(seed)
    log(f, 38, 108, 62, 72, 5, burnt, lit, rng)
    log(f, 90, 108, 66, 72, 5, burnt, lit, rng)
    log(f, 52, 110, 64, 70, 4, burnt, lit, rng)
    log(f, 77, 110, 65, 70, 4, burnt, lit, rng)


def crosslogs(f, burnt=False, lit=0.0, seed=4):
    rng = random.Random(seed)
    log(f, 32, 107, 96, 112, 6, burnt, lit, rng)
    log(f, 96, 106, 34, 113, 6, burnt, lit, rng)


def logs(f, burnt=False, lit=0.0, seed=3):
    teepee(f, burnt, lit, seed)
    crosslogs(f, burnt, lit, seed + 1)


def ash(f, rng):
    for _ in range(140):
        x = CX + rng.gauss(0, 16)
        y = 112 + rng.random() * 4
        f.dot(x, y, 'a' if rng.random() < 0.7 else 'A', 1 if rng.random() < 0.7 else 2)


def embers(f, rng, n, bright):
    for _ in range(n):
        x = CX + rng.gauss(0, 13)
        y = 108 + rng.random() * 6
        f.dot(x, y, 'E' if rng.random() < bright else 'e', 2)
        if rng.random() < bright * 0.5:
            f.dot(x + 0.5, y, 'F')
        if rng.random() < bright * 0.3:
            f.dot(x, y - 0.5, 'K')


def flame_colour(r, d):
    """Colour at height fraction r (0 base, 1 tip) and distance d from the axis (0..1)."""
    if r < 0.24 and d < 0.28:
        return 'W'
    if r < 0.36 and d < 0.42:
        return 'P'
    if r < 0.52 and d < 0.58:
        return 'Y'
    if r < 0.66 and d < 0.72:
        return 'o'
    if r < 0.8 and d < 0.86:
        return 'O'
    if d < 0.94 and r < 0.9:
        return 'R'
    if r < 0.96:
        return 'Q'
    return 'D'


def paint_flame(f, X, Y, col):
    cur = f.get(X, Y)
    if cur and cur in FLAME_ORDER and FLAME_ORDER.index(cur) > FLAME_ORDER.index(col):
        return
    f.put(X, Y, col)


def flame_body(f, cx, base, H, W, phase, sway=1.0):
    rows = int(H * RES)
    for k in range(rows):
        r = k / rows
        ka = k / RES                       # height in art units
        half = W / 2 * ((1 - r) ** 0.85) * (0.82 + 0.18 * math.sin(math.pi * min(1, r * 1.6)))
        half *= 1 + 0.12 * math.sin(ka * 0.45 - phase * 2.1) + 0.04 * math.sin(ka * 1.7 + phase * 3.3)
        c = cx + math.sin(ka * 0.11 - phase * 1.4) * r * 7 * sway
        Y = base * RES - k
        if half * RES < 0.75:
            paint_flame(f, c * RES, Y, 'D')
            continue
        for X in range(int((c - half) * RES), int((c + half) * RES) + 1):
            d = abs((X + 0.5) / RES - c) / max(half, 0.5)
            if d > 1:
                continue
            paint_flame(f, X, Y, flame_colour(r, d))


def fire(f, phase, H, W, rng, tongues=4):
    flame_body(f, CX, BASE, H, W, phase)
    for i in range(tongues):
        side = -1 if i % 2 == 0 else 1
        off = side * (W * 0.22 + (i // 2) * W * 0.12)
        th = H * (0.45 + 0.25 * math.sin(phase * 1.9 + i * 2.3) ** 2)
        flame_body(f, CX + off, BASE - 1, th, W * 0.42, phase * 1.3 + i, sway=1.6)
    # detached licks: little teardrops breaking off the top
    for i in range(int(H / 14)):
        x = CX + math.sin(phase * 2.7 + i * 1.9) * W * 0.25
        top = BASE - H * (0.88 + 0.22 * ((phase * 0.37 + i * 0.31) % 1))
        length = (3 + i % 2) * RES
        for k in range(length):
            r = k / length
            w = 1 if r < 0.3 else 2
            col = 'D' if r < 0.25 else ('R' if r < 0.6 else 'O')
            X = int(x * RES)
            for dx in range(w):
                paint_flame(f, X + dx - (w // 2), int(top * RES) + k, col)


def sparks(f, phase, n, H):
    rng = random.Random(99)
    for i in range(n):
        speed = 0.6 + rng.random()
        x0 = CX + rng.gauss(0, 14)
        t = ((phase * 0.13 * speed) + rng.random()) % 1
        y = BASE - H * 0.5 - t * 70
        x = x0 + math.sin(t * 6 + i) * 4
        big = t < 0.35 and i % 3 == 0
        f.dot(x, y, 'K' if t < 0.6 else 'k', 2 if big else 1)
        if t < 0.5:
            f.dot(x, y + 0.5, 'k')   # a short trail


def smoke(f, phase, thick=2):
    for Y in range((BASE - 4) * RES, 2 * RES, -1):
        rise = (BASE - 4) - Y / RES
        sway = math.sin((rise + phase * 4.5) / 9.0) * (2 + rise / 14)
        x = CX + sway + rise / 9
        if math.sin((rise - phase * 4.5) / 5.0) < -0.6:
            continue
        w = thick + (1 if rise > 30 else 0) + (1 if rise > 60 else 0)
        col = 'w' if rise < 25 else ('G' if rise < 60 else 'g')
        X0 = int(x * RES)
        for i in range(w * RES):
            if rise > 50 and (i + Y) % 3 == 0:
                continue
            edge = i == 0 or i == w * RES - 1
            c = col
            if edge:
                c = {'w': 'G', 'G': 'g', 'g': 'g'}[col]
            f.put(X0 + i, Y, c)


def build(out):
    rng = random.Random(5)
    clips = []

    def frame(fn):
        f = Frame()
        for i, s in enumerate(BACK_STONES):
            stone(f, *s, back=True, seed=i)
        fn(f)
        for i, s in enumerate(FRONT_STONES):
            stone(f, *s, seed=i)
        return f
    clips.append(('roaring', [frame(lambda f, i=i: (teepee(f, lit=0.3, seed=i), embers(f, rng, 18, 0.8), fire(f, i * 0.78, 84 + 6 * math.sin(i * 1.3), 54, rng), crosslogs(f, lit=0.35, seed=i), sparks(f, i, 18, 84))) for i in range(8)], 90))
    clips.append(('small', [frame(lambda f, i=i: (teepee(f, lit=0.12, seed=i), embers(f, rng, 12, 0.6), fire(f, i * 1.05, 34 + 3 * math.sin(i * 1.7), 30, rng, tongues=2), crosslogs(f, lit=0.15, seed=i))) for i in range(6)], 140))
    clips.append(('smoking', [frame(lambda f, i=i: (logs(f, seed=1), embers(f, random.Random(20 + i % 3), 18, 0.45), smoke(f, i))) for i in range(8)], 200))

    def collapsed(f):
        rng2 = random.Random(2)
        ash(f, random.Random(4))
        # the teepee has fallen in: short charred stubs lying in the ash
        log(f, 44, 104, 62, 96, 4, True, 0, rng2)
        log(f, 84, 104, 66, 95, 4, True, 0, rng2)
        log(f, 56, 108, 76, 101, 4, True, 0, rng2)
        crosslogs(f, burnt=True, seed=2)
    clips.append(('charcoal', [frame(collapsed)], 1000))

    frames = [fr for _, frs, _ in clips for fr in frs]
    COLS = 8
    rows = math.ceil(len(frames) / COLS)
    sheet = Image.new('RGBA', (COLS * PW, rows * PH), (0, 0, 0, 0))
    px = sheet.load()
    for i, fr in enumerate(frames):
        ox, oy = (i % COLS) * PW, (i // COLS) * PH
        for (x, y), c in fr.px.items():
            px[ox + x, oy + y] = PAL[c] + (255,)
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / 'sheet-large.png', optimize=True)
    meta_frames, tags, index = {}, [], 0
    for name, frs, duration in clips:
        start = index
        for j, _ in enumerate(frs):
            meta_frames[f'campfire-large #{name} {j}.aseprite'] = {
                'frame': {'x': (index % COLS) * FW, 'y': (index // COLS) * FH, 'w': FW, 'h': FH},
                'duration': duration,
            }
            index += 1
        tags.append({'name': name, 'from': start + 1, 'to': index, 'direction': 'forward'})
    meta = {'frames': meta_frames, 'meta': {
        'app': 'scripts/build-campfire-large-sheet.py', 'image': 'sheet-large.png',
        'size': {'w': COLS * FW, 'h': rows * FH}, 'pixelScale': RES, 'frameTags': tags}}
    (out / 'sheet-large.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(f'wrote {out / "sheet-large.png"} ({sheet.width}x{sheet.height} px, {len(frames)} frames at {RES}x)')


if __name__ == '__main__':
    build(OUT)
