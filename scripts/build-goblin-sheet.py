"""Build the extended goblin sprite sheet.

Reads the original reduced sheet (base.png / base.json) and writes sheet.png /
sheet.json with:
  * rows 0-3  : original clips (idle, sleeping+dead, rolling, wave)
  * rows 4-9  : new work clips (read, think, saw, anvil, weld, write)
  * rows 10-19: the same 10 rows again, with a purple floppy hat drawn on

All new art is authored here as tiny pixel grids so it can be tweaked and
rebuilt:  python3 scripts/build-goblin-sheet.py
"""

import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/goblin-scout'
FS = 64
COLS = 8

PAL = {
    'G': (74, 148, 58),     # goblin skin
    't': (132, 136, 142),   # tunic (re-tinted at runtime; keep it one blob per frame)
    'b': (130, 84, 45),     # trousers / wood dark
    'W': (235, 237, 233),   # eyes / white
    'P': (132, 72, 176),    # hat purple
    'p': (88, 44, 124),     # hat shade / band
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

HAT = [
    '....PPP.....',
    '..PPPPPP....',
    '.PP..PPPP...',
    'P.....PPPP..',
    '......PPPPP.',
    '.....PPPPPP.',
    '...pppppppppp',
]
# Hat knocked off and lying on its side on the ground (sleeping frames).
HAT_FALLEN = [
    '.p..........',
    'ppPP........',
    'ppPPPPP...P.',
    'ppPPPPPPPP..',
    'ppPPPPPPP...',
    '.p..........',
]
HAT_FALLEN_X, HAT_FALLEN_Y = 39, 34

# Hat origin relative to the eye's top-left pixel (eye at (32, 28) in idle 0).
HAT_DX, HAT_DY = -6, -9


class Frame:
    def __init__(self):
        self.px = {}
        self.front = {}
        self._body = False

    def put(self, x, y, c):
        if c == '.':
            self.px.pop((x, y), None)
            self.front.pop((x, y), None)
            return
        self.px[(x, y)] = c
        if not self._body:
            self.front[(x, y)] = c

    def grid(self, rows, ox, oy):
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                self.put(ox + dx, oy + dy, c)

    def pts(self, pts, c):
        for x, y in pts:
            self.put(x, y, c)

    def body(self, dx=0, dy=0, head_dy=0, eyes=None):
        self._body = True
        for ry, row in enumerate(BODY):
            for rx, c in enumerate(row):
                if c == '.':
                    continue
                y = BODY_Y + ry + (head_dy if ry < 6 else 0) + (dy if ry < 13 else 0)
                x = BODY_X + rx + dx
                if eyes and c == 'W':
                    c = eyes
                self.put(x, y, c)
        self._body = False
        return (32 + dx, 28 + dy + head_dy)  # eye anchor for the hat


def draw_hat(img, ox, oy, ex, ey):
    for ry, row in enumerate(HAT):
        for rx, c in enumerate(row):
            if c != '.':
                img.putpixel((ox + ex + HAT_DX + rx, oy + ey + HAT_DY + ry), PAL[c] + (255,))


# ----------------------------------------------------------------- activities
def read_frames():
    out = []
    for i in range(8):
        f = Frame()
        nod = 1 if i in (2, 3) else 0
        eye = f.body(head_dy=nod)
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
        out.append((f, eye, 220))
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
        eye = f.body(eyes='W')
        f.pts(BACK_ARM, 'G')
        # hand on chin
        f.pts([(35, 31), (36, 32), (37, 33), (38, 32), (38, 31)], 'G')
        f.pts(bubbles[i], 'W')
        if i == 4:  # idea!
            f.pts([(43, 20), (44, 20), (45, 20), (43, 21), (45, 21), (44, 22)], '.')
            f.grid(['.Y.', 'YYY', 'YYY', '.a.'], 43, 18)
            f.pts([(41, 17), (47, 17), (44, 16), (42, 21), (46, 21)], 'W')
        out.append((f, eye, 260 if i not in (3, 4) else 380))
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
        eye = f.body(dx=1 if p == 2 else 0)
        f.pts([(x + (1 if p == 2 else 0), y) for x, y in BACK_ARM], 'G')
        sawhorse(f)
        # arm + saw handle + blade, slanting down into the plank
        hx = 36 + p
        f.pts([(35 + (1 if p == 2 else 0), 31), (hx, 32), (hx + 1, 32)], 'G')
        f.pts([(hx + 1, 31), (hx + 2, 31), (hx + 2, 32)], 'b')
        f.pts([(hx + 3, 32), (hx + 4, 33), (hx + 5, 33), (hx + 5, 34), (hx + 6, 34), (hx + 6, 35)], 's')
        if p == 2:
            f.pts([(43 + (i % 3), 37), (44, 39)], 'o')
        out.append((f, eye, 140))
    return out


def anvil(f):
    f.grid(['aaaaaaaa', '.AAAAAA', '...AAA', '...AAA', '.AAAAAAA'], 38, 35)


def anvil_frames():
    out = []
    for i, pose in enumerate(['up', 'up', 'mid', 'hit', 'hit', 'mid']):
        f = Frame()
        eye = f.body(head_dy=1 if pose == 'hit' else 0)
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
        out.append((f, eye, 120 if pose == 'hit' else 160))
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
        eye = f.body(eyes='A')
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
        out.append((f, eye, 90))
    return out


def write_frames():
    out = []
    strokes = [0, 1, 2, 1, 0, 1, 2, 3]
    for i, s in enumerate(strokes):
        f = Frame()
        eye = f.body(head_dy=1)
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
        out.append((f, eye, 180))
    return out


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


def find_eye(img, ox, oy):
    white = PAL['W'] + (255,)
    for y in range(FS - 1):
        for x in range(FS - 1):
            if all(img.getpixel((ox + x + a, oy + y + b)) == white for a in (0, 1) for b in (0, 1)):
                return x, y
    return None


def main():
    base = Image.open(ROOT / 'base.png').convert('RGBA')
    meta = json.loads((ROOT / 'base.json').read_text())
    base_rows = base.height // FS
    rows = base_rows + len(WORK)
    sheet = Image.new('RGBA', (COLS * FS, rows * FS * 2), (0, 0, 0, 0))
    sheet.paste(base, (0, 0))

    frames = dict(meta['frames'])
    tags = list(meta['meta']['frameTags'])
    count = len(frames)
    anchors = {}  # (col,row) -> eye pos for hats on new frames
    fronts = {}

    for r, (name, fn) in enumerate(WORK):
        row = base_rows + r
        made = fn()
        assert len(made) <= COLS, name
        start = count + 1
        for c, (f, eye, duration) in enumerate(made):
            ox, oy = c * FS, row * FS
            for (x, y), ch in f.px.items():
                sheet.putpixel((ox + x, oy + y), PAL[ch] + (255,))
            assert tunic_components(sheet, ox, oy) == 1, f'{name} frame {c}: tunic split'
            anchors[(c, row)] = eye
            fronts[(c, row)] = f.front
            frames[f'goblin_scout #{name} {c}.aseprite'] = {
                'frame': {'x': ox, 'y': oy, 'w': FS, 'h': FS},
                'rotated': False,
                'trimmed': False,
                'spriteSourceSize': {'x': 0, 'y': 0, 'w': FS, 'h': FS},
                'sourceSize': {'w': FS, 'h': FS},
                'duration': duration,
            }
            count += 1
        tags.append({'name': name, 'from': start, 'to': count, 'direction': 'forward', 'color': '#000000ff'})

    # hat copy
    hat_y = rows * FS
    sheet.paste(sheet.crop((0, 0, COLS * FS, hat_y)), (0, hat_y))
    for row in range(rows):
        for c in range(COLS):
            ox, oy = c * FS, hat_y + row * FS
            if row == 1 and c < 4:  # sleeping: hat has fallen off onto the ground in front
                for ry, line in enumerate(HAT_FALLEN):
                    for rx, ch in enumerate(line):
                        if ch != '.':
                            sheet.putpixel((ox + HAT_FALLEN_X + rx, oy + HAT_FALLEN_Y + ry), PAL[ch] + (255,))
                continue
            if row in (1, 2):  # dead / rolling: no hat
                continue
            eye = anchors.get((c, row)) or find_eye(sheet, ox, oy)
            if eye:
                draw_hat(sheet, ox, oy, *eye)
            for (x, y), ch in fronts.get((c, row), {}).items():
                sheet.putpixel((ox + x, oy + y), PAL[ch] + (255,))

    sheet.save(ROOT / 'sheet.png')
    meta['frames'] = frames
    meta['meta']['frameTags'] = tags
    meta['meta']['size'] = {'w': sheet.width, 'h': sheet.height}
    meta['meta']['hatOffsetY'] = hat_y
    (ROOT / 'sheet.json').write_text(json.dumps(meta, indent=1))
    print('wrote', sheet.size, 'tags', [t['name'] for t in tags])


if __name__ == '__main__':
    main()
