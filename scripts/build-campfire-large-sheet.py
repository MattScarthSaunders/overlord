"""Build the large campfire sheet used behind the goblins in the thread view.

Same four clips as the small sheet (roaring, small, smoking, charcoal), drawn
at 128x128 with more detail, as if we'd walked up to the workspace's fire.
Writes src/assets/campfire/sheet-large.png + sheet-large.json.

    python3 scripts/build-campfire-large-sheet.py
"""

import json
import math
import random
import sys
from pathlib import Path

from PIL import Image

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/campfire'
FW, FH = 128, 128
CX = 64
BASE = 110
PAL = {
    'S': (104, 108, 112), 's': (70, 72, 78), 'h': (146, 150, 152), 'x': (44, 44, 50),
    'L': (118, 76, 40), 'l': (78, 48, 26), 'm': (150, 102, 58), 'r': (204, 160, 104), 'q': (164, 118, 70),
    'C': (34, 30, 32), 'c': (58, 52, 52), 'a': (120, 116, 112), 'A': (156, 152, 146),
    'E': (236, 92, 34), 'e': (148, 44, 28), 'F': (255, 170, 60),
    'W': (255, 250, 220), 'Y': (255, 220, 92), 'O': (248, 146, 42), 'R': (222, 72, 32), 'D': (150, 38, 28),
    'K': (255, 238, 160), 'k': (255, 180, 80),
    'g': (128, 130, 132), 'G': (176, 178, 176), 'w': (206, 206, 202),
}

class Frame:
    def __init__(self): self.px = {}
    def put(self, x, y, c):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < FW and 0 <= y < FH: self.px[(x, y)] = c
    def get(self, x, y): return self.px.get((int(x), int(y)))

def stone(f, x, y, w, h, back=False):
    for yy in range(h):
        for xx in range(w):
            # round the corners
            if (xx in (0, w-1)) and (yy in (0, h-1)): continue
            c = 's' if back else 'S'
            if yy == h-1 or (xx == w-1 and yy > 0): c = 'x' if back else 's'
            elif yy <= 1 and xx <= w//2 and not back: c = 'h'
            f.put(x+xx, y+yy, c)

FRONT_STONES = [(22,108,10,7),(31,112,11,7),(42,115,11,7),(53,116,11,7),(64,116,11,7),(75,115,11,7),(86,112,11,7),(96,108,10,7),(16,103,8,6),(104,103,8,6)]
BACK_STONES = [(24,98,8,5),(34,95,8,5),(45,93,8,5),(57,92,8,5),(69,92,8,5),(80,93,8,5),(91,95,8,5),(100,98,8,5)]

def log(f, x0, y0, x1, y1, thick, burnt=False, lit=0.0, rng=None):
    """Solid shaded log: fill every pixel within thick/2 of the segment."""
    rng = rng or random.Random(0)
    vx, vy = x1-x0, y1-y0
    L2 = vx*vx + vy*vy
    L = math.sqrt(L2)
    nx, ny = -vy/L, vx/L
    if ny > 0: nx, ny = -nx, -ny          # normal points up (towards the light)
    rad = thick/2
    for y in range(int(min(y0, y1)-rad-1), int(max(y0, y1)+rad+2)):
        for x in range(int(min(x0, x1)-rad-1), int(max(x0, x1)+rad+2)):
            t = ((x-x0)*vx + (y-y0)*vy) / L2
            if t < 0 or t > 1: continue
            px, py = x0 + vx*t, y0 + vy*t
            side = (x-px)*nx + (y-py)*ny      # + towards the top edge
            if abs(side) > rad: continue
            along = t*L
            grain = (int(along/3) + int(side+rad)) % 5 == 0
            if burnt:
                c = 'c' if side > rad-1.2 else 'C'
                if rng.random() < 0.06: c = 'a'
            else:
                if side > rad-1.2: c = 'm'
                elif side < -rad+1.2: c = 'l'
                else: c = 'l' if grain else 'L'
                if lit and side > rad-2 and rng.random() < lit: c = 'E' if rng.random() < 0.5 else 'F'
            f.put(x, y, c)
    # cut end at the near end (x0, y0)
    for y in range(int(y0-rad), int(y0+rad)+1):
        for x in range(int(x0-rad), int(x0+rad)+1):
            d = math.hypot(x-x0, y-y0)
            if d <= rad:
                f.put(x, y, 'c' if burnt else ('q' if d > rad-1.1 else ('r' if d > 0.9 else 'q')))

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
    for _ in range(60):
        x = CX + rng.gauss(0, 16); y = 112 + rng.random()*4
        f.put(x, y, 'a' if rng.random() < 0.7 else 'A')

def embers(f, rng, n, bright):
    for _ in range(n):
        x = CX + rng.gauss(0, 13); y = 108 + rng.random()*6
        f.put(x, y, 'E' if rng.random() < bright else 'e')
        if rng.random() < bright*0.4: f.put(x+1, y, 'F')

def flame_body(f, cx, base, H, W, phase, sway=1.0):
    for k in range(int(H)):
        r = k / H
        half = W/2 * ((1 - r) ** 0.85) * (0.82 + 0.18*math.sin(math.pi*min(1, r*1.6)))
        half *= 1 + 0.12*math.sin(k*0.45 - phase*2.1)
        c = cx + math.sin(k*0.11 - phase*1.4) * r * 7 * sway
        if half < 0.5: 
            f.put(c, base-k, 'D'); continue
        for x in range(int(c-half), int(c+half)+1):
            d = abs(x-c)/max(half, 0.5)
            if r < 0.3 and d < 0.3: col = 'W'
            elif r < 0.55 and d < 0.58: col = 'Y'
            elif r < 0.8 and d < 0.86: col = 'O'
            elif d < 0.97 and r < 0.93: col = 'R'
            else: col = 'D'
            # don't paint darker over brighter from an earlier tongue
            cur = f.get(x, base-k)
            order = 'DROYW'
            if cur and cur in order and order.index(cur) > order.index(col): continue
            f.put(x, base-k, col)

def fire(f, phase, H, W, rng, tongues=4):
    flame_body(f, CX, BASE, H, W, phase)
    for i in range(tongues):
        side = -1 if i % 2 == 0 else 1
        off = side * (W*0.22 + (i//2)*W*0.12)
        th = H * (0.45 + 0.25*math.sin(phase*1.9 + i*2.3)**2)
        flame_body(f, CX+off, BASE-1, th, W*0.42, phase*1.3+i, sway=1.6)
    # detached licks
    for i in range(int(H/14)):
        x = CX + math.sin(phase*2.7 + i*1.9)*W*0.25
        top = BASE - H*(0.88 + 0.22*((phase*0.37 + i*0.31) % 1))
        for y in range(int(top), int(top)+3+i%2):
            f.put(x, y, 'R' if y == int(top) else 'O')

def sparks(f, phase, n, H):
    rng = random.Random(99)
    for i in range(n):
        speed = 0.6 + rng.random()
        x0 = CX + rng.gauss(0, 14)
        t = ((phase*0.13*speed) + rng.random()) % 1
        y = BASE - H*0.5 - t*70
        x = x0 + math.sin(t*6 + i)*4
        f.put(x, y, 'K' if t < 0.6 else 'k')

def smoke(f, phase, thick=2):
    for y in range(BASE-4, 2, -1):
        rise = BASE-4-y
        sway = math.sin((rise + phase*4.5)/9.0) * (2 + rise/14)
        x = CX + sway + rise/9
        if math.sin((rise - phase*4.5)/5.0) < -0.6: continue
        w = thick + (1 if rise > 30 else 0) + (1 if rise > 60 else 0)
        col = 'w' if rise < 25 else ('G' if rise < 60 else 'g')
        for i in range(w):
            if rise > 50 and (i + rise) % 3 == 0: continue
            f.put(x+i, y, col)

def build(out):
    rng = random.Random(5)
    clips = []
    def frame(fn):
        f = Frame()
        for s in BACK_STONES: stone(f, *s, back=True)
        fn(f)
        for s in FRONT_STONES: stone(f, *s)
        return f
    clips.append(('roaring', [frame(lambda f, i=i: (teepee(f, lit=0.3, seed=i), embers(f, rng, 14, 0.8), fire(f, i*0.78, 84 + 6*math.sin(i*1.3), 54, rng), crosslogs(f, lit=0.35, seed=i), sparks(f, i, 14, 84))) for i in range(8)], 90))
    clips.append(('small', [frame(lambda f, i=i: (teepee(f, lit=0.12, seed=i), embers(f, rng, 10, 0.6), fire(f, i*1.05, 34 + 3*math.sin(i*1.7), 30, rng, tongues=2), crosslogs(f, lit=0.15, seed=i))) for i in range(6)], 140))
    clips.append(('smoking', [frame(lambda f, i=i: (logs(f, seed=1), embers(f, random.Random(20 + i % 3), 16, 0.45), smoke(f, i))) for i in range(8)], 200))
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
    sheet = Image.new('RGBA', (COLS*FW, math.ceil(len(frames)/COLS)*FH), (0, 0, 0, 0))
    for i, fr in enumerate(frames):
        ox, oy = (i % COLS)*FW, (i // COLS)*FH
        for (x, y), c in fr.px.items():
            sheet.putpixel((ox+x, oy+y), PAL[c] + (255,))
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / 'sheet-large.png')
    meta_frames, tags, index = {}, [], 0
    for name, frs, duration in clips:
        start = index
        for j, _ in enumerate(frs):
            meta_frames[f'campfire-large #{name} {j}.aseprite'] = {
                'frame': {'x': (index % COLS)*FW, 'y': (index // COLS)*FH, 'w': FW, 'h': FH},
                'duration': duration,
            }
            index += 1
        tags.append({'name': name, 'from': start + 1, 'to': index, 'direction': 'forward'})
    meta = {'frames': meta_frames, 'meta': {
        'app': 'scripts/build-campfire-large-sheet.py', 'image': 'sheet-large.png',
        'size': {'w': sheet.width, 'h': sheet.height}, 'frameTags': tags}}
    (out / 'sheet-large.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(f'wrote {out / "sheet-large.png"} ({sheet.width}x{sheet.height}, {len(frames)} frames)')


if __name__ == '__main__':
    build(OUT)
