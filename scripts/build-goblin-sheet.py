"""Build the extended goblin sprite sheet.

Reads the original reduced sheet (base.png / base.json) and writes sheet.png /
sheet.json with:
  * rows 0-3  : original clips (idle, sleeping+dead, rolling, wave)
  * rows 4-9  : new work clips (read, think, saw, anvil, weld, write)
  * rows 10-11: walk and run, lifted from the full original sheet (full/) with
                its red-eyed, dagger-holding look turned back into ours

All new art is authored here as tiny pixel grids so it can be tweaked and
rebuilt:  python3 scripts/build-goblin-sheet.py

The sheet is put together at 1x (64px frames) and then remastered to RES x
(see remaster_tile): a Scale2x pass to smooth the shapes, then shading, a
selective outline, pupils, a mouth and a belt drawn at the finer resolution.
sheet.json keeps 1x coordinates: the app draws the sheet at its 1x size and
the extra pixels show up as finer detail.
"""

import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/goblin-scout'
FS = 64
COLS = 8
RES = 2

PAL = {
    'G': (74, 148, 58),     # goblin skin
    't': (132, 136, 142),   # tunic (re-tinted at runtime; keep it one blob per frame)
    'b': (130, 84, 45),     # trousers / wood dark
    'W': (235, 237, 233),   # eyes / white
    'K': (150, 44, 44),     # book cover
    'k': (232, 222, 190),   # paper
    'n': (40, 34, 44),      # ink
    'o': (198, 152, 92),    # light wood
    's': (176, 182, 178),   # steel
    'A': (58, 60, 70),      # iron dark
    'a': (104, 108, 120),   # iron light
    'R': (236, 104, 36),    # hot metal
    'Y': (255, 216, 96),    # spark
    'C': (190, 232, 255),   # weld arc
    'L': (31, 71, 37),      # closed eyelid (drawn as a thin line by the remaster)
    'p': (33, 61, 35),      # pursed lips (whistling; no grin drawn)
    'e': (120, 118, 112),   # pebble
}

# ---------------------------------------------------------------- body parts
# Body without arms, facing right. Origin (26, 25) matches idle frame 0.
BODY = [
    'G......G',
    'GGGG.GGGGGG',
    'GGGGGGGGGGGG',
    '.GGGGGWWGGGW',
    '...GGGWWGGGW',
    '..GGGGGGGGGG',
    '...tttttt',
    '...ttttttt',
    '....ttttt',
    '..ttttttt',
    '.bbbbbbbbb',
    '.bbbbbbbbbb',
    '.bbbb...bbb',
    '..GG.....GG',
    '..G.......G',
]
BODY_X, BODY_Y = 26, 25

# Back arm hanging out behind (from the original idle pose).
BACK_ARM = [(26, 31), (27, 31), (28, 31), (23, 32), (24, 32), (25, 32), (24, 33)]

class Frame:
    def __init__(self):
        self.px = {}

    def put(self, x, y, c):
        if c == '.':
            self.px.pop((x, y), None)
            return
        self.px[(x, y)] = c

    def grid(self, rows, ox, oy):
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                self.put(ox + dx, oy + dy, c)

    def pts(self, pts, c):
        for x, y in pts:
            self.put(x, y, c)

    def body(self, dx=0, dy=0, head_dy=0, eyes=None, blink=False, upto=len(BODY), twitch=False):
        for ry, row in enumerate(BODY[:upto]):
            for rx, c in enumerate(row):
                if c == '.':
                    continue
                y = BODY_Y + ry + (head_dy if ry < 6 else 0) + (dy if ry < 13 else 0)
                x = BODY_X + rx + dx
                if eyes and c == 'W':
                    c = eyes
                if blink and c == 'W':
                    c = 'L' if ry == 4 else 'G'
                self.put(x, y, c)
        if twitch:
            # back ear flicks out
            hy = BODY_Y + head_dy + dy
            self.put(BODY_X + dx, hy, '.')
            self.put(BODY_X + dx - 1, hy, 'G')
            self.put(BODY_X + dx - 1, hy + 1, 'G')


# ----------------------------------------------------------------- activities
def read_frames():
    out = []
    for i in range(8):
        f = Frame()
        nod = 1 if i in (2, 3) else 0
        f.body(head_dy=nod)
        f.pts(BACK_ARM, 'G')
        # open book held up in front of the face
        # book held up, cover towards us, page edges towards the goblin
        f.grid(['kKKKK', 'kKYYK', 'kKKKK', 'kKKKK', 'kKKKK'], 38, 29 + nod)
        if i == 5:  # page turning over the top
            f.pts([(39, 28 + nod), (40, 27 + nod), (41, 27 + nod)], 'k')
        if i == 6:
            f.pts([(40, 28 + nod), (41, 28 + nod), (42, 28 + nod)], 'k')
        # front arm up to the book
        f.pts([(35, 31), (36, 32), (37, 32)], 'G')
        out.append((f, 220))
    return out


def think_frames():
    out = []
    bubbles = [
        [],
        [(39, 26)],
        [(39, 26), (41, 24)],
        [(39, 26), (41, 24), (43, 21), (44, 20), (45, 21), (44, 22)],
        [(39, 26), (41, 24), (43, 21), (44, 20), (45, 21), (44, 22)],
        [(39, 26), (41, 24)],
    ]
    for i in range(6):
        f = Frame()
        f.body(eyes='W')
        f.pts(BACK_ARM, 'G')
        # hand on chin
        f.pts([(35, 31), (36, 32), (37, 33), (38, 32), (38, 31)], 'G')
        f.pts(bubbles[i], 'W')
        if i == 4:  # idea!
            f.pts([(43, 20), (44, 20), (45, 20), (43, 21), (45, 21), (44, 22)], '.')
            f.grid(['.Y.', 'YYY', 'YYY', '.a.'], 43, 18)
            f.pts([(41, 17), (47, 17), (44, 16), (42, 21), (46, 21)], 'W')
        out.append((f, 260 if i not in (3, 4) else 380))
    return out


def sawhorse(f):
    # plank on a trestle
    f.grid(['oooooooooo', 'bbbbbbbbbb'], 38, 34)
    f.pts([(40, 36), (39, 37), (39, 38), (38, 39), (45, 36), (46, 37), (46, 38), (47, 39)], 'b')


def saw_frames():
    out = []
    pushes = [0, 1, 2, 1]
    for i, p in enumerate(pushes * 2):
        f = Frame()
        f.body(dx=1 if p == 2 else 0)
        f.pts([(x + (1 if p == 2 else 0), y) for x, y in BACK_ARM], 'G')
        sawhorse(f)
        # arm + saw handle + blade, slanting down into the plank
        hx = 36 + p
        f.pts([(35 + (1 if p == 2 else 0), 31), (hx, 32), (hx + 1, 32)], 'G')
        f.pts([(hx + 1, 31), (hx + 2, 31), (hx + 2, 32)], 'b')
        f.pts([(hx + 3, 32), (hx + 4, 33), (hx + 5, 33), (hx + 5, 34), (hx + 6, 34), (hx + 6, 35)], 's')
        if p == 2:
            f.pts([(43 + (i % 3), 37), (44, 39)], 'o')
        out.append((f, 140))
    return out


def anvil(f):
    f.grid(['aaaaaaaa', '.AAAAAA', '...AAA', '...AAA', '.AAAAAAA'], 38, 35)


def anvil_frames():
    out = []
    for i, pose in enumerate(['up', 'up', 'mid', 'hit', 'hit', 'mid']):
        f = Frame()
        f.body(head_dy=1 if pose == 'hit' else 0)
        f.pts(BACK_ARM, 'G')
        anvil(f)
        glow = 'Y' if pose == 'hit' else 'R'
        f.pts([(40, 34), (41, 34), (42, 34)], 'R')
        f.put(41, 34, glow)
        if pose == 'up':
            f.pts([(35, 30), (36, 29), (37, 28)], 'G')
            f.pts([(38, 27), (38, 26)], 'b')
            f.pts([(37, 25), (38, 25), (39, 25), (37, 24), (38, 24), (39, 24)], 'A')
        elif pose == 'mid':
            f.pts([(35, 31), (36, 30), (37, 30)], 'G')
            f.pts([(38, 30), (39, 30)], 'b')
            f.pts([(40, 29), (40, 30), (40, 31), (41, 29), (41, 30), (41, 31)], 'A')
        else:
            f.pts([(35, 31), (36, 32), (37, 32)], 'G')
            f.pts([(38, 32), (39, 32)], 'b')
            f.pts([(40, 32), (40, 33), (41, 32), (41, 33), (42, 32), (42, 33)], 'A')
            sparks = [(39, 32), (43, 31), (44, 33), (38, 33)] if i == 3 else [(44, 30), (45, 32), (38, 31)]
            f.pts(sparks, 'Y')
        out.append((f, 120 if pose == 'hit' else 160))
    return out


def weld_frames():
    out = []
    spark_sets = [
        [(43, 33), (44, 35)],
        [(42, 33), (45, 34), (44, 32)],
        [(44, 33), (45, 36)],
        [(43, 32), (45, 35), (46, 33)],
    ]
    for i in range(8):
        f = Frame()
        # goggles: dark lenses over the eyes
        f.body(eyes='A')
        f.pts([(33, 28)], 'a')
        f.pts(BACK_ARM, 'G')
        # work bench + metal plate
        f.grid(['aaaaaaaa', 'bbbbbbbb', '.b....b.', '.b....b.', '.b....b.'], 38, 35)
        # torch in front hand, pointing down at the plate
        f.pts([(35, 31), (36, 32), (37, 32)], 'G')
        f.pts([(38, 31), (39, 32), (40, 33)], 'A')
        tip = (41 + (i // 2) % 3, 34)
        f.put(*tip, 'C' if i % 2 == 0 else 'W')
        f.pts([(x, 35) for x in range(39, tip[0])], 'R')
        f.pts(spark_sets[i % 4], 'Y')
        out.append((f, 90))
    return out


def write_frames():
    out = []
    strokes = [0, 1, 2, 1, 0, 1, 2, 3]
    for i, s in enumerate(strokes):
        f = Frame()
        f.body(head_dy=1)
        f.pts(BACK_ARM, 'G')
        # stump with an open book on it
        f.grid(['kkkkkkk', 'KKKKKKK', '.bbbbb.', '.bobbb.', '.bbbbb.', 'bbbbbbb'], 38, 33)
        # ink lines appear as we go
        lines = min(i, 5)
        f.pts([(39 + j, 33) for j in range(lines)], 'n')
        # arm and quill
        hx = 37 + s
        f.pts([(35, 31), (36, 32)], 'G')
        f.put(hx, 32, 'G')
        f.put(hx + 1, 32, 'n')
        f.pts([(hx + 1, 31), (hx + 2, 30), (hx + 2, 29), (hx + 3, 28)], 'W')
        out.append((f, 180))
    return out


# ------------------------------------------------------------ idle variants
# Arms hanging loose by the sides.
BACK_HANG = [(28, 31), (28, 32), (27, 33), (27, 34)]
FRONT_HANG = [(35, 31), (36, 32), (36, 33), (36, 34)]
# Hands shoved in the trouser pockets.
BACK_POCKET = [(28, 31), (27, 32), (27, 33), (28, 34)]
FRONT_POCKET = [(35, 31), (36, 32), (36, 33), (35, 34)]
FRONT_FOOT = [(35, 38), (36, 38), (36, 39)]


def idle_frames():
    """Just stood about: breathing, blinking, the odd ear twitch."""
    poses = [
        ({}, 900),
        ({'blink': True}, 110),
        ({}, 1300),
        ({'head_dy': 1}, 800),
        ({}, 1000),
        ({'twitch': True}, 160),
        ({}, 900),
        ({'blink': True}, 110),
    ]
    out = []
    for kw, duration in poses:
        f = Frame()
        f.body(**kw)
        f.pts(BACK_HANG, 'G')
        f.pts(FRONT_HANG, 'G')
        out.append((f, duration))
    return out


def pockets_frames():
    """Hands in pockets, flicking a pebble up with a toe."""
    # (head down?, foot, pebble, duration)
    steps = [
        (0, 'rest', (40, 39), 1600),
        (1, 'rest', (40, 39), 700),
        (1, 'back', (40, 39), 220),
        (1, 'kick', (40, 37), 100),
        (1, 'rest', (41, 35), 110),
        (1, 'rest', (41, 34), 140),
        (1, 'rest', (40, 36), 110),
        (1, 'rest', (40, 39), 800),
    ]
    feet = {
        'rest': FRONT_FOOT,
        'back': [(34, 38), (35, 38), (35, 39)],
        'kick': [(37, 37), (38, 37), (37, 38)],
    }
    out = []
    for head, foot, pebble, duration in steps:
        f = Frame()
        f.body(head_dy=head)
        f.pts(FRONT_FOOT, '.')
        f.pts(feet[foot], 'G')
        f.pts(BACK_POCKET, 'G')
        f.pts(FRONT_POCKET, 'G')
        f.put(*pebble, 'e')
        f.put(pebble[0] + 1, pebble[1], 'e')
        out.append((f, duration))
    return out


NOTE = ['.kk', '.k.', 'kk.', 'kk.']


def whistle_frames():
    """Hands behind the back, whistling a tune."""
    # Each note: (first frame, start x, start y); it drifts up and forward.
    notes = [(0, 39, 26), (4, 39, 26)]
    out = []
    for i in range(8):
        f = Frame()
        f.body(twitch=i == 5)
        f.pts([(28, 31), (27, 32), (27, 33), (28, 33)], 'G')   # arm folded behind
        f.put(38, 30, 'G')                                     # lips pushed out
        f.put(37, 30, 'p')
        for first, x, y in notes:
            age = (i - first) % 8
            if age < 6:
                f.grid(NOTE, x + age, y - 2 * age - 2)
        out.append((f, 300))
    return out


def sit_frames():
    """Sat on the ground, legs out, tapping its toes."""
    poses = [
        ({}, False, 1300),
        ({'blink': True}, False, 110),
        ({}, False, 1000),
        ({}, True, 260),
        ({}, False, 260),
        ({}, True, 260),
        ({}, False, 1200),
        ({'head_dy': 1}, False, 900),
    ]
    out = []
    for kw, tap, duration in poses:
        f = Frame()
        f.body(dy=3, upto=10, **kw)            # head and tunic, sunk down
        f.grid(['.......bbb', 'bbbbbbbbbbb', 'bbbbbbbbbbbb'], 28, 37)   # seat, knees, legs out front
        f.pts([(28, 34), (28, 35), (27, 36), (27, 37)], 'G')    # hand resting on the ground
        f.pts([(35, 34), (36, 35), (37, 35), (38, 36)], 'G')                      # hand on knee
        f.pts([(40, 37), (40, 36)] if not tap else [(40, 37), (41, 37)], 'G')    # toes
        out.append((f, duration))
    return out


IDLE = [
    ('idle', idle_frames),
    ('pockets', pockets_frames),
    ('whistle', whistle_frames),
    ('sit', sit_frames),
]


WORK = [
    ('read', read_frames),
    ('think', think_frames),
    ('saw', saw_frames),
    ('anvil', anvil_frames),
    ('weld', weld_frames),
    ('write', write_frames),
]


def tunic_components(img, ox, oy):
    tunic = PAL['t'] + (255,)
    cells = {(x, y) for y in range(FS) for x in range(FS) if img.getpixel((ox + x, oy + y)) == tunic}
    n = 0
    while cells:
        n += 1
        stack = [cells.pop()]
        while stack:
            x, y = stack.pop()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    if (x + dx, y + dy) in cells:
                        cells.remove((x + dx, y + dy))
                        stack.append((x + dx, y + dy))
    return n


# Clips taken from the full original sheet: (our name, its tag).
FULL_CLIPS = [('walk', 'walk weapon'), ('run', 'run weapon')]
FULL_EYE = (210, 42, 42)       # its red eyes -> our white ones
FULL_DAGGER = (165, 165, 165)  # its dagger -> dropped


def full_clip_frames(tag_name):
    """Frames of one clip from the full sheet, recoloured to match ours."""
    full_dir = ROOT / 'full'
    full = Image.open(full_dir / 'sheet.png').convert('RGBA')
    full_meta = json.loads((full_dir / 'sheet.json').read_text())
    entries = list(full_meta['frames'].values())
    tag = next(t for t in full_meta['meta']['frameTags'] if t['name'] == tag_name)
    out = []
    for entry in entries[tag['from'] - 1:tag['to']]:
        f = entry['frame']
        tile = full.crop((f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h']))
        px = tile.load()
        for y in range(tile.height):
            for x in range(tile.width):
                r, g, b, a = px[x, y]
                if a and (r, g, b) == FULL_EYE:
                    px[x, y] = PAL['W'] + (255,)
                elif a and (r, g, b) == FULL_DAGGER:
                    px[x, y] = (0, 0, 0, 0)
        out.append((tile, entry['duration']))
    return out


def add_frame(frames, ox, oy, name, c, duration):
    frames[f'goblin_scout #{name} {c}.aseprite'] = {
        'frame': {'x': ox, 'y': oy, 'w': FS, 'h': FS},
        'rotated': False,
        'trimmed': False,
        'spriteSourceSize': {'x': 0, 'y': 0, 'w': FS, 'h': FS},
        'sourceSize': {'w': FS, 'h': FS},
        'duration': duration,
    }


# ------------------------------------------------------------------ remaster
SKIN = PAL['G']
TUNIC = PAL['t']
TROUSERS = PAL['b']
WHITE = PAL['W']


def tone(base, k, add=0):
    return tuple(min(255, int(c * k + add + 0.5)) for c in base)


def shade_ramp(base):
    """(highlight, base, shadow, outline) for one material."""
    return tone(base, 1.1, 14), base, tone(base, 0.76), tone(base, 0.42)


# The tunic ramp is written into sheet.json so the runtime can re-tint all four.
RAMPS = {
    SKIN: ((118, 186, 72), SKIN, (50, 112, 50), (22, 50, 30)),
    TUNIC: shade_ramp(TUNIC),
    TROUSERS: ((160, 108, 60), TROUSERS, (96, 60, 34), (48, 30, 20)),
}
NO_OUTLINE = {PAL['Y'], PAL['C'], PAL['R']}   # sparks, weld arc, hot metal
PUPIL = (24, 20, 28)
BELT = (78, 52, 32)
BELT_LINE = (56, 36, 24)
BUCKLE = (222, 186, 92)
BUCKLE_LO = (164, 128, 56)
FANG = (240, 236, 214)


def components(cells):
    cells = set(cells)
    out = []
    while cells:
        start = cells.pop()
        stack, comp = [start], [start]
        while stack:
            x, y = stack.pop()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    n = (x + dx, y + dy)
                    if n in cells:
                        cells.remove(n)
                        stack.append(n)
                        comp.append(n)
        out.append(comp)
    return out


def scale2x(g, size):
    """EPX / Scale2x: doubles the grid, rounding off stair-steps without new colours."""
    W = size * 2
    h = [[None] * W for _ in range(W)]

    def at(x, y):
        return g[y][x] if 0 <= x < size and 0 <= y < size else None
    for y in range(size):
        for x in range(size):
            P = g[y][x]
            A, B, C, D = at(x, y - 1), at(x + 1, y), at(x - 1, y), at(x, y + 1)
            e = [P, P, P, P]
            if C == A and C != D and A != B:
                e[0] = A
            if A == B and A != C and B != D:
                e[1] = B
            if D == C and D != B and C != A:
                e[2] = C
            if B == D and B != A and D != C:
                e[3] = D
            h[2 * y][2 * x], h[2 * y][2 * x + 1], h[2 * y + 1][2 * x], h[2 * y + 1][2 * x + 1] = e
    return h


def remaster_tile(tile, sleeping=False):
    """One 1x frame -> one RES x frame."""
    assert RES == 2, 'remaster_tile is written for Scale2x'
    px = tile.load()
    g = [[(px[x, y][:3] if px[x, y][3] else None) for x in range(FS)] for y in range(FS)]

    # Sleep marks are tunic-coloured blobs above the body: bake them white.
    comps = components([(x, y) for y in range(FS) for x in range(FS) if g[y][x] == TUNIC])
    if sleeping and len(comps) > 1:
        low = max(max(y for _, y in c) for c in comps)
        for c in comps:
            if max(y for _, y in c) != low:
                for x, y in c:
                    g[y][x] = WHITE

    # Eyes: small white blobs set in the skin.
    eyes = []
    for c in components([(x, y) for y in range(FS) for x in range(FS) if g[y][x] == WHITE]):
        if len(c) <= 4 and any(0 <= x + dx < FS and 0 <= y + dy < FS and g[y + dy][x + dx] == SKIN
                               for x, y in c for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            eyes.append(c)
    lids = components([(x, y) for y in range(FS) for x in range(FS) if g[y][x] == PAL['L']])
    pursed = any(g[y][x] == PAL['p'] for y in range(FS) for x in range(FS))

    h = scale2x(g, FS)
    W = FS * RES

    def hat(x, y):
        return h[y][x] if 0 <= x < W and 0 <= y < W else None

    # Shading: light from the top left; tucked-under edges fall into shadow.
    out = [[None] * W for _ in range(W)]
    for y in range(W):
        for x in range(W):
            m = h[y][x]
            if m is None:
                continue
            if m not in RAMPS:
                out[y][x] = m
                continue
            hi, base, lo, _ = RAMPS[m]
            up, left, down, right = hat(x, y - 1), hat(x - 1, y), hat(x, y + 1), hat(x + 1, y)
            c = base
            if up is not None and up != m and up in RAMPS:
                c = lo
            elif up is None or left is None or hat(x - 1, y - 1) is None:
                c = hi
            elif m == SKIN and hat(x, y - 2) is None:
                c = hi
            if c == base and (down is None or right is None):
                c = lo
            out[y][x] = c

    # Belt where the tunic meets the trousers, buckle in the middle.
    belt = [(x, y) for y in range(W) for x in range(W)
            if h[y][x] == TUNIC and TROUSERS in (hat(x, y + 1), hat(x, y + 2))]
    for x, y in belt:
        out[y][x] = BELT_LINE if hat(x, y + 1) == TROUSERS else BELT
    if belt:
        top = min(y for _, y in belt)
        row = sorted(x for x, y in belt if y == top)
        if len(row) >= 6:
            bx = row[len(row) // 2]
            for dx in (0, 1):
                out[top][bx + dx] = BUCKLE
                if (bx + dx, top + 1) in belt:
                    out[top + 1][bx + dx] = BUCKLE_LO

    # Closed eyes: a thin dark line along the bottom of the eye.
    for y in range(W):
        for x in range(W):
            if h[y][x] == PAL['L']:
                lid = hat(x, y + 1) == PAL['L']
                out[y][x] = RAMPS[SKIN][3] if lid else SKIN
                if lid and hat(x - 1, y) == SKIN and hat(x - 1, y + 1) == SKIN:
                    out[y][x - 1] = RAMPS[SKIN][3]   # lid reaches as far back as the open eye
            elif h[y][x] == PAL['p']:
                out[y][x] = RAMPS[SKIN][3]

    # Mouth under the eyes, with a fang near the front (unless whistling).
    anchors = eyes + lids
    if anchors and not pursed:
        my = (max(max(y for _, y in c) for c in anchors) + 1) * RES
        start = min(min(x for x, _ in c) for c in anchors) * RES + 1
        front = max((x for x in range(W) if h[my][x] == SKIN), default=None)
        if front is not None and front - start >= 4:
            for x in range(start, front - 1):
                if h[my][x] == SKIN:
                    out[my][x] = RAMPS[SKIN][3]
            if h[my + 1][front - 3] == SKIN:
                out[my + 1][front - 3] = FANG

    # Eyes: whites grown a pixel up and back into the skin, pupils kept small.
    # With both eyes showing they look opposite ways (back one back and down,
    # front one forward and up): a bit derpy.
    eyes.sort(key=lambda c: min(x for x, _ in c))
    for index, comp in enumerate(eyes):
        xs = [x for x, _ in comp]
        ys = [y for _, y in comp]
        x0, x1 = min(xs) * RES - 1, (max(xs) + 1) * RES - 1
        y0, y1 = min(ys) * RES - 1, (max(ys) + 1) * RES - 1
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if hat(x, y) in (SKIN, WHITE):
                    out[y][x] = WHITE
        wide = max(xs) > min(xs)
        pw = 2 if wide else 1
        looks_back = len(eyes) > 1 and index == 0
        px0 = x0 + (0 if wide else 1) if looks_back else x1 - pw + 1
        py0 = y1 - 2 if looks_back else (y0 + 1 if len(eyes) > 1 else y0 + 2)
        for y in range(py0, py0 + 2):
            for x in range(px0, px0 + pw):
                out[y][x] = PUPIL

    # Selective outline: each edge takes the darkest tone of what it wraps.
    res = [row[:] for row in out]
    for y in range(W):
        for x in range(W):
            if h[y][x] is not None:
                continue
            best = None
            for dx, dy in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                n = hat(x + dx, y + dy)
                if n is None or n in NO_OUTLINE:
                    continue
                if n in RAMPS:
                    best = RAMPS[n][3]
                    if n == SKIN:
                        break
                elif best is None:
                    best = tone(n, 0.35)
            if best:
                res[y][x] = best

    img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    p = img.load()
    tunic_tones = set(RAMPS[TUNIC])
    for y in range(W):
        for x in range(W):
            c = res[y][x]
            if c is None:
                continue
            if c in tunic_tones:
                # Only the tunic may use its tones, or the runtime re-tint would catch it too.
                near = {hat(x + dx, y + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)}
                assert TUNIC in near, f'tunic tone {c} outside the tunic at {x},{y}'
            p[x, y] = c + (255,)
    return img


def remaster_sheet(sheet, sleeping_tiles):
    out = Image.new('RGBA', (sheet.width * RES, sheet.height * RES), (0, 0, 0, 0))
    for oy in range(0, sheet.height, FS):
        for ox in range(0, sheet.width, FS):
            tile = sheet.crop((ox, oy, ox + FS, oy + FS))
            if tile.getbbox():
                out.paste(remaster_tile(tile, (ox, oy) in sleeping_tiles), (ox * RES, oy * RES))
    return out


def main():
    base = Image.open(ROOT / 'base.png').convert('RGBA')
    meta = json.loads((ROOT / 'base.json').read_text())
    base_rows = base.height // FS
    rows = base_rows + len(WORK) + len(FULL_CLIPS) + len(IDLE)
    sheet = Image.new('RGBA', (COLS * FS, rows * FS), (0, 0, 0, 0))
    sheet.paste(base, (0, 0))

    frames = {key.replace('#idle ', '#fidget '): value for key, value in meta['frames'].items()}
    # The original bouncy idle is kept as 'fidget' (busy goblins); 'idle' is redrawn below.
    tags = [dict(t, name='fidget') if t['name'] == 'idle' else t for t in meta['meta']['frameTags']]
    count = len(frames)

    drawn = [(base_rows + r, name, fn) for r, (name, fn) in enumerate(WORK)]
    drawn += [(base_rows + len(WORK) + len(FULL_CLIPS) + r, name, fn) for r, (name, fn) in enumerate(IDLE)]
    for row, name, fn in drawn:
        made = fn()
        assert len(made) <= COLS, name
        start = count + 1
        for c, (f, duration) in enumerate(made):
            ox, oy = c * FS, row * FS
            for (x, y), ch in f.px.items():
                sheet.putpixel((ox + x, oy + y), PAL[ch] + (255,))
            assert tunic_components(sheet, ox, oy) == 1, f'{name} frame {c}: tunic split'
            add_frame(frames, ox, oy, name, c, duration)
            count += 1
        tags.append({'name': name, 'from': start, 'to': count, 'direction': 'forward', 'color': '#000000ff'})

    for r, (name, tag_name) in enumerate(FULL_CLIPS):
        row = base_rows + len(WORK) + r
        made = full_clip_frames(tag_name)
        assert len(made) <= COLS, name
        start = count + 1
        for c, (tile, duration) in enumerate(made):
            ox, oy = c * FS, row * FS
            sheet.paste(tile, (ox, oy))
            assert tunic_components(sheet, ox, oy) == 1, f'{name} frame {c}: tunic split'
            add_frame(frames, ox, oy, name, c, duration)
            count += 1
        tags.append({'name': name, 'from': start, 'to': count, 'direction': 'forward', 'color': '#000000ff'})

    entries = list(frames.values())
    sleep_tag = next(t for t in tags if t['name'] == 'sleeping')
    sleeping_tiles = {(e['frame']['x'], e['frame']['y']) for e in entries[sleep_tag['from'] - 1:sleep_tag['to']]}
    remaster_sheet(sheet, sleeping_tiles).save(ROOT / 'sheet.png', optimize=True)
    meta['frames'] = frames
    meta['meta']['frameTags'] = tags
    meta['meta']['size'] = {'w': sheet.width, 'h': sheet.height}   # 1x: the app's units
    meta['meta']['pixelScale'] = RES   # PNG pixels per frame unit
    meta['meta']['tunicRamp'] = [list(c) for c in RAMPS[TUNIC]]
    (ROOT / 'sheet.json').write_text(json.dumps(meta, indent=1))
    print('wrote', (sheet.width * RES, sheet.height * RES), 'tags', [t['name'] for t in tags])


if __name__ == '__main__':
    main()
