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
COLS = 10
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
    'p': (33, 61, 35),      # pursed lips (no grin drawn)
    'e': (120, 118, 112),   # pebble
    'M': (24, 40, 34),      # welding mask lens
    'x': (60, 52, 66),      # a line of writing (drawn as a thin line by the remaster)
    'P': (236, 112, 170),   # bubblegum
    'q': (255, 178, 214),   # bubblegum shine
    'B': (70, 96, 170),     # book, blue
    'u': (60, 130, 110),    # book, teal
    'm': (196, 156, 64),    # book, mustard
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


class Frame:
    def __init__(self):
        self.px = {}
        self.lights = []   # (x, y, radius, rgb): lit up by the remaster

    def light(self, x, y, radius, rgb):
        self.lights.append((x, y, radius, rgb))

    def put(self, x, y, c):
        if c == '.':
            self.px.pop((x, y), None)
            return
        self.px[(x, y)] = c

    def grid(self, rows, ox, oy):
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                self.put(ox + dx, oy + dy, c)

    def over(self, rows, ox, oy):
        """Like grid, but '.' leaves what's underneath."""
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                if c != '.':
                    self.put(ox + dx, oy + dy, c)

    def pts(self, pts, c):
        for x, y in pts:
            self.put(x, y, c)

    def path(self, points, c):
        """Straight lines through each point in turn (arms, tools)."""
        for (x0, y0), (x1, y1) in zip(points, points[1:]):
            steps = max(abs(x1 - x0), abs(y1 - y0), 1)
            for i in range(steps + 1):
                self.put(int(x0 + (x1 - x0) * i / steps + 0.5), int(y0 + (y1 - y0) * i / steps + 0.5), c)

    def body(self, dx=0, dy=0, head_dy=0, eyes=None, blink=False, upto=len(BODY), twitch=False, head_dx=0):
        for ry, row in enumerate(BODY[:upto]):
            for rx, c in enumerate(row):
                if c == '.':
                    continue
                y = BODY_Y + ry + (head_dy if ry < 6 else 0) + (dy if ry < 13 else 0)
                x = BODY_X + rx + dx + (head_dx if ry < 6 else 0)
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
# Leg stances (rows y=35..39, drawn from x=BODY_X). STAND is the plain body.
LEGS_X, LEGS_Y = BODY_X, 35
STAND = BODY[10:]
WIDE = [            # braced, feet apart
    '..bbbbbbbb',
    '.bbbbbbbbbb',
    'bbbb....bbbb',
    'GG........GG',
    'G..........G',
]
LUNGE = [           # leaning into it, front knee bent
    '..bbbbbbbb',
    '.bbbbbbbbbbb',
    'bbb.....bbbb',
    'GG.......GG.',
    'G.........GG',
]
CROUCH = [          # squatting down (upper body sunk 2 rows; rows y=37..39)
    '.bbbbbbbbbb',
    '.bbb....bbb',
    'GGG.....GGG',
]
SPARK_LIGHT = (255, 186, 92)
ARC_LIGHT = (176, 222, 255)


def stance(f, legs, dy=0, head_dy=0, head_dx=0, **kw):
    """Head and tunic (rows 0-9) plus a leg stance."""
    f.body(dy=dy, head_dy=head_dy, upto=10, head_dx=head_dx, **kw)
    if legs is CROUCH:
        f.over(CROUCH, LEGS_X, 37)
    else:
        f.over(legs, LEGS_X, LEGS_Y)


def think_frames():
    """Chin in hand, other arm propping the elbow: '?' ... then a lightbulb."""
    out = []
    for i in range(8):
        f = Frame()
        perk = i in (5, 6)
        stance(f, STAND, head_dy=-1 if perk else 0)
        # elbow propped on the back arm, folded across the belly
        f.pts([(32, 33), (33, 33), (34, 33), (35, 33)], 'G')
        f.path([(35, 31), (36, 33), (37, 32), (38, 31)], 'G')   # forearm up to the chin
        f.put(38, 30 - (1 if perk else 0), 'G')
        if i == 4:   # tapping a foot
            f.pts([(35, 38), (36, 38), (36, 39)], '.')
            f.pts([(35, 38), (36, 38), (37, 38)], 'G')
        if 1 <= i <= 4:
            f.over(['W'], 40, 27)
        if 2 <= i <= 4:
            f.over(['WW', 'WW'], 41, 24)
        if i in (3, 4):
            f.over([
                '.WWWWW.',
                'WWWnnWW',
                'WWWWnWW',
                'WWWnWWW',
                'WWWWWWW',
                '.WWnWW.',
            ], 42, 16)
        if perk:
            f.over(['.YYY.', 'YYYYY', 'YYYYY', '.YYY.', '..a..', '..a..'], 42, 15)
            f.pts([(40, 15), (48, 15), (44, 13), (41, 19), (47, 19)] if i == 5
                  else [(39, 16), (49, 16), (44, 12)], 'W')
            f.light(44, 17, 9, (255, 230, 140))
        out.append((f, {0: 600, 3: 500, 4: 700, 5: 500}.get(i, 280)))
    return out


def saw_frames():
    """Lunging into a two-handed saw stroke on a sawhorse."""
    out = []
    strokes = [0, 1, 2, 3, 2, 1, 0, 1]
    for i, p in enumerate(strokes):
        f = Frame()
        lean = 1 if p >= 2 else 0
        stance(f, LUNGE, head_dx=lean)
        # sawhorse with a plank across it, cut deepening as we go
        f.over(['oooooooooooo', 'bbbbbbbbbbbb'], 40, 34)
        f.path([(42, 36), (41, 39)], 'b')
        f.path([(43, 36), (44, 39)], 'b')
        f.path([(49, 36), (48, 39)], 'b')
        f.path([(50, 36), (51, 39)], 'b')
        cut = min(2, i // 3)
        f.pts([(46, 34 + k) for k in range(cut)], 'A')
        # saw: handle in both hands, blade angled down through the plank
        hx = 38 + p
        f.over(['bb', 'bb'], hx, 31)
        f.path([(hx + 2, 32), (hx + 6, 35)], 's')
        f.path([(hx + 2, 33), (hx + 6, 36)], 's')
        f.pts([(hx + 3, 34), (hx + 5, 35), (hx + 7, 36)], 'A')   # teeth
        # both arms reach to the handle
        f.path([(35 + lean, 31), (36 + lean, 32), (hx - 1, 32)], 'G')
        f.path([(35, 33), (hx - 1, 33)], 'G')
        # sawdust drifting down
        if p >= 2 or i % 2:
            f.pts([(46 + (i % 2), 37 + (i % 3)), (45, 39 - (i % 2))], 'o')
        out.append((f, 130))
    return out


MASK = [               # welding helmet over the face, visor slot across the eyes
    '..aaaa.',
    '.aaaaaa',
    'aaaaaaa',
    'aMMMMMa',
    'aaaaaaa',
    '.aaaaa.',
]


SHELF = [
    'bbbbbbbbbb',
    'bnnnnnnnnb',
    'bKKnBBumnb',
    'bKKnBBumnb',
    'bKKBBBummb',
    'bKKBBBummb',
    'bKKBBBummb',
    'boooooooob',
    'bnnnnnnnnb',
    'bmBBnuuKKb',
    'bmBBnuuKKb',
    'bmBBuuuKKb',
    'bmBBuuuKKb',
    'bmBBuuuKKb',
    'boooooooob',
    'bnnnnnnnnb',
    'bkkKKnBBnb',
    'bkkKKnBBnb',
    'bbbbbbbbbb',
]
SHELF_X, SHELF_Y = 44, 21
# The two books it reads: (colour, slot pixels on the shelf, where the hand reaches)
SHELF_BOOKS = [
    ('B', [(x, y) for x in (46, 47) for y in range(30, 35)], (46, 32)),
    ('K', [(x, y) for x in (45, 46) for y in range(23, 28)], (45, 26)),
]


def open_book(f, colour, lift=None, y=30):
    """Open book held up to read, pages towards the goblin's face."""
    f.over([
        'kkkXkkk',
        'kxxXxxk',
        'kkkXkkk',
        'kxxXxkk',
        'XXXXXXX',
    ], 36, y)
    for yy in range(y, y + 5):
        for xx in range(36, 43):
            if f.px.get((xx, yy)) == 'X':
                f.put(xx, yy, colour)
    if lift:
        f.pts(lift, 'k')
    f.path([(35, 31), (35, 33), (35, y + 3)], 'G')     # near hand on the left edge
    f.pts([(43, y + 1), (43, y + 2)], 'G')              # far hand on the right edge


def read_frames():
    """At a bookshelf: take a book, read, turn pages, ponder, put it back, take another."""
    flips = [
        [(40, 29), (40, 28), (41, 27)],
        [(39, 28), (38, 28), (39, 27)],
    ]
    out = []
    for colour, slot, reach in SHELF_BOOKS:
        script = [
            ('reach', 350), ('take', 300), ('read', 1000), ('flip0', 150), ('flip1', 150),
            ('read', 900), ('think', 900), ('flip0', 150), ('flip1', 150), ('read', 900), ('return', 350),
        ]
        for step, duration in script:
            f = Frame()
            stance(f, STAND, head_dy=1 if step in ('read', 'flip0', 'flip1') else 0)
            f.over(SHELF, SHELF_X, SHELF_Y)
            if step not in ('reach', 'return'):
                f.pts(slot, 'n')                       # gap where the book was
            if step in ('reach', 'return'):
                f.path([(35, 31), (38, 31), reach], 'G')
            elif step == 'take':
                f.over([colour * 2] * 4, 37, 30)       # closed book pulled to the chest
                f.path([(35, 31), (36, 32), (37, 33)], 'G')
            elif step == 'think':
                f.over([colour * 2] * 4, 35, 32)       # tucked under the arm
                f.path([(35, 31), (37, 32), (38, 31)], 'G')
                f.put(38, 30, 'G')                      # hand on chin
                f.pts([(40, 26), (41, 24), (42, 22)], 'W')
            else:
                lift = flips[int(step[-1])] if step.startswith('flip') else None
                open_book(f, colour, lift)
            out.append((f, duration))
    return out


ANVIL = [               # in front of the goblin, over its legs (y=35..39)
    'aaaaaaaaaaaaaaa',
    '.AAAAAAAAAAAAAA',
    '....AAAAAAAA...',
    '....AAAAAAAA...',
    '..AAAAAAAAAAAA.',
]


def anvil_frames():
    """Stood behind the anvil: tongs hold a hot bar on it, the hammer comes down onto it."""
    out = []
    poses = ['up', 'up', 'mid', 'hit', 'hit', 'mid', 'up', 'up']
    for i, pose in enumerate(poses):
        f = Frame()
        hit = pose == 'hit'
        stance(f, WIDE, head_dy=1 if pose != 'up' else 0)
        f.over(ANVIL, 29, 35)
        f.pts([(x, 34) for x in range(37, 42)], 'Y' if hit else 'R')    # the bar on the anvil
        # back hand across the belly, tongs gripping the bar's end
        f.path([(28, 34), (35, 34)], 'G')
        f.pts([(36, 34), (36, 33)], 'A')
        # hammer arm: raised overhead, swinging, striking the bar
        if pose == 'up':
            f.path([(35, 31), (38, 29), (39, 27)], 'G')
            f.path([(39, 26), (39, 23)], 'b')
            f.over(['AAAA', 'AAAA'], 38, 21)
        elif pose == 'mid':
            f.path([(35, 31), (38, 30), (40, 29)], 'G')
            f.path([(41, 29), (43, 29)], 'b')
            f.over(['AA', 'AA', 'AA'], 44, 28)
        else:
            f.path([(35, 31), (36, 32), (37, 32)], 'G')
            f.put(38, 32, 'b')
            f.over(['AAA', 'AAA'], 38, 32)
            f.pts([(x, 34) for x in range(37, 42)], 'Y')
            sparks = ([(36, 30), (42, 31), (44, 33), (35, 32), (41, 29), (45, 31), (43, 34)] if i == 3
                      else [(42, 30), (45, 32), (36, 31), (44, 34)])
            f.pts(sparks, 'Y')
            f.light(39, 33, 12 if i == 3 else 9, SPARK_LIGHT)
        out.append((f, 110 if hit else 170))
    return out


BENCH = [              # in front of the goblin, over its legs (y=35..39)
    'ooooooooooooooo',
    'bbbbbbbbbbbbbbb',
    '.b...........b.',
    '.bbbbbbbbbbbbb.',
    '.b...........b.',
]


def weld_frames():
    """Behind a workbench in a welding mask: one hand holds the piece, the other runs the torch."""
    spark_sets = [
        [(-1, -2), (2, -1), (1, -3), (-2, 0)],
        [(1, -2), (3, 0), (-2, -1), (2, -3)],
        [(-1, -3), (3, -1), (2, -2), (-3, -1)],
        [(2, -2), (-2, -2), (3, -1), (0, -3)],
    ]
    out = []
    for i in range(8):
        f = Frame()
        lit = i not in (3, 7)
        stance(f, STAND, head_dy=1)
        f.over(MASK, 31, 26)
        f.pts([(29, 29), (30, 29)], 'A')                         # strap
        if lit:
            f.pts([(33, 29), (34, 29)], 'C')                     # visor catches the arc
        f.over(BENCH, 29, 35)
        # the piece on the bench, held down by the back hand; the seam glows behind the torch
        f.over(['aaaaaaaa', 'AAAAAAAA'], 37, 33)
        tip_x = 39 + min(5, (i * 5) // 7)
        f.pts([(x, 33) for x in range(38, tip_x)], 'R')
        f.path([(28, 34), (36, 34)], 'G')
        # torch hand, nozzle angled down at the seam
        f.path([(35, 31), (37, 30), (tip_x - 1, 30)], 'G')
        f.pts([(tip_x, 30), (tip_x + 1, 31)], 'A')
        if lit:
            f.put(tip_x + 1, 32, 'C' if i % 2 == 0 else 'W')
            f.pts([(tip_x + 1 + dx, 32 + dy) for dx, dy in spark_sets[i % 4]], 'Y')
            f.light(tip_x + 1, 32, 12 if i % 2 == 0 else 10, ARC_LIGHT)
        out.append((f, 90))
    return out


def sitting(f, head_dy=0, **kw):
    """Sat on the ground, legs out (as in the sit idle)."""
    f.body(dy=3, upto=10, head_dy=head_dy, **kw)
    f.over(['.......bbb', 'bbbbbbbbbbb', 'bbbbbbbbbbbb'], 28, 37)
    f.pts([(40, 37), (40, 36)], 'G')     # toes up


def write_frames():
    """Sat with a book on its lap, writing; taps the quill on its chin, dips it in the ink."""
    out = []
    strokes = [0, 1, 2, 1, 'chin', 0, 1, 2, 'dip']
    for i, st in enumerate(strokes):
        f = Frame()
        sitting(f, head_dy=0 if st == 'chin' else 1)
        # ink pot on the ground beside it
        f.over(['.a.', 'nnn', 'nnn'], 42, 37)
        # book open on the lap, filling up with writing
        f.over(['kkkKkkk', 'kkkKkkk', 'KKKKKKK'], 33, 35)
        written = min(i + 1, 6)
        f.pts([(33 + k, 35) for k in range(min(written, 3))], 'x')
        f.pts([(37 + k, 35) for k in range(max(0, min(written - 3, 3)))], 'x')
        f.pts([(33, 36)], 'G')                                    # back hand holds the book
        if st == 'chin':
            f.path([(35, 34), (37, 34), (38, 33)], 'G')
            f.path([(38, 32), (39, 31), (40, 30)], 'k')
        elif st == 'dip':
            f.path([(35, 34), (38, 36), (41, 36)], 'G')
            f.path([(42, 36), (43, 35), (44, 34)], 'k')
        else:
            hx = 36 + st
            f.path([(35, 34), (hx, 35)], 'G')
            f.put(hx + 1, 35, 'n')                                 # nib on the page
            f.path([(hx + 1, 34), (hx + 2, 33), (hx + 3, 32)], 'k')
        out.append((f, {'chin': 900, 'dip': 450}.get(st, 200)))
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


BUBBLES = [
    (['PP', 'PP'], 38, 29),
    (['.PP.', 'PqPP', 'PPPP', '.PP.'], 38, 28),
    (['.PPPP.', 'PqPPPP', 'PqPPPP', 'PPPPPP', 'PPPPPP', '.PPPP.'], 38, 27),
    ([
        '..PPPP..',
        '.PqqPPP.',
        'PqPPPPPP',
        'PqPPPPPP',
        'PPPPPPPP',
        'PPPPPPPP',
        '.PPPPPP.',
        '..PPPP..',
    ], 38, 26),
]


def gum_frames():
    """Hands in pockets chewing gum: blow a bubble, bigger, bigger... pop, all over its face."""
    out = []
    steps = [
        ('chew', 300), ('lips', 300), ('chew', 300), ('lips', 300),
        (0, 260), (1, 260), (2, 320), (3, 600),
        ('pop', 90), ('splat', 1500),
    ]
    for step, duration in steps:
        f = Frame()
        f.body()
        f.pts(BACK_POCKET, 'G')
        f.pts(FRONT_POCKET, 'G')
        if step == 'lips' or isinstance(step, int):
            f.put(37, 30, 'p')
        if step == 'lips':
            f.put(38, 30, 'P')                 # gum showing between chews
        if isinstance(step, int):
            rows, x, y = BUBBLES[step]
            f.over(rows, x, y)
        elif step == 'pop':
            f.pts([(37, 24), (41, 23), (45, 26), (46, 30), (44, 34), (40, 34), (35, 26)], 'P')
            f.pts([(39, 25), (44, 29), (42, 32)], 'q')
            f.over(['.PPP', 'PPPP', '.PP.'], 36, 28)
        elif step == 'splat':
            f.over([
                '..P.PP..',
                '.PPPPPPP',
                'PPqPPPPPP',
                '.PPPPPPPP',
                '..PPPPPP.',
                '...P..P..',
                '......P..',
            ], 33, 26)
        out.append((f, duration))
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
    ('gum', gum_frames),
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


def remaster_tile(tile, sleeping=False, lights=()):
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
            elif h[y][x] == PAL['x']:
                out[y][x] = PAL['n'] if y % 2 else PAL['k']   # ink on the lower half of each row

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

    # Light from sparks / the weld arc: warm the surfaces near it (in two bands,
    # to keep it pixel-art) and hang a faint halo in the air around it. The
    # tunic is left alone so the runtime re-tint still finds its colours.
    tunic_tones = set(RAMPS[TUNIC])
    halo = {}
    for lx, ly, radius, rgb in lights:
        cx, cy, r = (lx + 0.5) * RES, (ly + 0.5) * RES, radius * RES
        for y in range(max(0, int(cy - r)), min(W, int(cy + r) + 1)):
            for x in range(max(0, int(cx - r)), min(W, int(cx + r) + 1)):
                d = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) ** 0.5 / r
                if d >= 1:
                    continue
                c = res[y][x]
                if c is None:
                    if y >= 40 * RES:
                        continue            # nothing to light below the ground
                    # a small soft core, then a dithered fringe
                    alpha = 64 if d < 0.4 else (34 if d < 0.7 and (x + y) % 2 == 0 else 0)
                    if alpha > halo.get((x, y), (None, 0))[1]:
                        halo[(x, y)] = (rgb, alpha)
                elif c not in tunic_tones and h[y][x] is not None:
                    # surfaces only: outlines stay dark so shapes keep their edges
                    k = 0.38 if d < 0.4 else (0.18 if d < 0.75 else 0.07)
                    res[y][x] = tuple(int(a + (b - a) * k + 0.5) for a, b in zip(c, rgb))

    img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    p = img.load()
    for (x, y), (rgb, alpha) in halo.items():
        p[x, y] = rgb + (alpha,)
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


def remaster_sheet(sheet, sleeping_tiles, tile_lights):
    out = Image.new('RGBA', (sheet.width * RES, sheet.height * RES), (0, 0, 0, 0))
    for oy in range(0, sheet.height, FS):
        for ox in range(0, sheet.width, FS):
            tile = sheet.crop((ox, oy, ox + FS, oy + FS))
            if tile.getbbox():
                remastered = remaster_tile(tile, (ox, oy) in sleeping_tiles, tile_lights.get((ox, oy), ()))
                out.paste(remastered, (ox * RES, oy * RES))
    return out


def main():
    base = Image.open(ROOT / 'base.png').convert('RGBA')
    meta = json.loads((ROOT / 'base.json').read_text())
    base_rows = base.height // FS

    # Every new clip as (name, [(tile or Frame, duration)]); long clips wrap onto more rows.
    clips = [(name, fn()) for name, fn in WORK]
    clips += [(name, full_clip_frames(tag_name)) for name, tag_name in FULL_CLIPS]
    clips += [(name, fn()) for name, fn in IDLE]
    rows = base_rows + sum(-(-len(made) // COLS) for _, made in clips)
    sheet = Image.new('RGBA', (COLS * FS, rows * FS), (0, 0, 0, 0))
    sheet.paste(base, (0, 0))

    frames = {key.replace('#idle ', '#fidget '): value for key, value in meta['frames'].items()}
    # The original bouncy idle is kept as 'fidget' (busy goblins); 'idle' is redrawn below.
    tags = [dict(t, name='fidget') if t['name'] == 'idle' else t for t in meta['meta']['frameTags']]
    count = len(frames)

    tile_lights = {}
    row = base_rows
    for name, made in clips:
        start = count + 1
        for c, (art, duration) in enumerate(made):
            ox, oy = (c % COLS) * FS, (row + c // COLS) * FS
            if isinstance(art, Frame):
                for (x, y), ch in art.px.items():
                    sheet.putpixel((ox + x, oy + y), PAL[ch] + (255,))
                tile_lights[(ox, oy)] = art.lights
            else:
                sheet.paste(art, (ox, oy))
            assert tunic_components(sheet, ox, oy) == 1, f'{name} frame {c}: tunic split'
            add_frame(frames, ox, oy, name, c, duration)
            count += 1
        row += -(-len(made) // COLS)
        tags.append({'name': name, 'from': start, 'to': count, 'direction': 'forward', 'color': '#000000ff'})

    entries = list(frames.values())
    sleep_tag = next(t for t in tags if t['name'] == 'sleeping')
    sleeping_tiles = {(e['frame']['x'], e['frame']['y']) for e in entries[sleep_tag['from'] - 1:sleep_tag['to']]}
    remaster_sheet(sheet, sleeping_tiles, tile_lights).save(ROOT / 'sheet.png', optimize=True)
    meta['frames'] = frames
    meta['meta']['frameTags'] = tags
    meta['meta']['size'] = {'w': sheet.width, 'h': sheet.height}   # 1x: the app's units
    meta['meta']['pixelScale'] = RES   # PNG pixels per frame unit
    meta['meta']['tunicRamp'] = [list(c) for c in RAMPS[TUNIC]]
    (ROOT / 'sheet.json').write_text(json.dumps(meta, indent=1))
    print('wrote', (sheet.width * RES, sheet.height * RES), 'tags', [t['name'] for t in tags])


if __name__ == '__main__':
    main()
