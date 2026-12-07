"""The drawn goblin clips: work (busy goblins) and idle pastimes.

Each clip is a function returning a list of rig Frames. Poses are written
against the rig: pick a stance with f.body(), hang arms off the shoulders with
f.arm() (shoulder -> elbow -> hand, kept to arm's length), and place props on a layer (see rig.LAYERS) with f.sprite()/f.path().
"""

from .rig import FRONT_FOOT, Frame

SPARK_LIGHT = (255, 186, 92)
ARC_LIGHT = (176, 222, 255)
BULB_LIGHT = (255, 230, 140)

# ------------------------------------------------------------------- props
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
# The books it reads: (colour, its slot on the shelf, where the hand reaches)
SHELF_BOOKS = [
    ('B', [(x, y) for x in (46, 47) for y in range(30, 35)], (46, 32)),
    ('K', [(x, y) for x in (45, 46) for y in range(23, 28)], (45, 27)),
]
OPEN_BOOK = [       # X is the cover colour
    'kkkXkkk',
    'kxxXxxk',
    'kkkXkkk',
    'kxxXxkk',
    'XXXXXXX',
]
END = ['.o.', 'obo', '.o.']   # a log's cut end (rounded, with its heart)


def _pile():
    """Logs stacked end-on: three, two, one."""
    rows = [[' '] * 9 for _ in range(9)]
    for top, lefts in ((0, (3,)), (3, (1, 5)), (6, (0, 3, 6))):
        for left in lefts:
            for dy, row in enumerate(END):
                for dx, c in enumerate(row):
                    rows[top + dy][left + dx] = c
    return [''.join(r).replace(' ', '.') for r in rows]


LOG_PILE = _pile()
STUMP = [
    '.oooooooo.',
    '.bbbbbbbb.',
    '.bbobbbbb.',
    '.bbbbbbbb.',
    'bbbbbbbbbb',
]
LOG = ['oooo', 'bbbb', 'bbbb', 'bbbb', 'bbbb', 'bbbb']          # stood on end on the block
HALF = ['oo', 'bb', 'bb', 'bb', 'bb']
FALLEN = ['obbbb', 'obbbb']                                     # a half lying on the ground
CARRIED = ['obbbbo', 'obbbbo', 'obbbbo']                                # a log carried across the chest
# Axe heads, by which way the blade faces (s is the edge).
AXE_UP = ['sss', 'aaa', 'aa.']
AXE_RIGHT = ['aa.', 'aas', 'aas', 'aa.']
AXE_DOWN = ['aaa', 'aaa', 'sss']
AXE_STOOD = ['.aa', 'saa', '.aa']   # stood on its handle, edge facing back


def axe(f, grip, tip, head, head_at, layer='held'):
    """Handle from just below the grip to the tip, head at head_at."""
    f.path([grip, tip], 'b', layer)
    f.sprite(head, *head_at, layer)


def smear(pivot, radius, start, end, width=3):
    """A swing's motion blur: a band around pivot from angle start to end
    (degrees, 0 = right, 90 = up), solid near the end and broken up at the tail."""
    import math
    px, py = pivot
    out = set()
    steps = int(abs(end - start) / 3) + 1
    for i in range(steps + 1):
        t = i / steps
        a = math.radians(start + (end - start) * t)
        for k in range(width):
            if t < 0.35 and (i + k) % 2:
                continue        # thinning tail
            r = radius - k
            out.add((round(px + r * math.cos(a)), round(py - r * math.sin(a))))
    return sorted(out)
ANVIL = [          # face-on, in front of the goblin
    'aaaaaaaaaaaaaa',
    '.AAAAAAAAAAAA.',
    '....AAAAAA....',
    '....AAAAAA....',
    '..AAAAAAAAAA..',
]
BENCH = [
    'ooooooooooooooo',
    'bbbbbbbbbbbbbbb',
    '.b...........b.',
    '.bbbbbbbbbbbbb.',
    '.b...........b.',
]
MASK = [            # welding helmet over the face, visor slot across the eyes
    '..aaaa.',
    '.aaaaaa',
    'aaaaaaa',
    'aMMMMMa',
    'aaaaaaa',
    '.aaaaa.',
]
LAP_BOOK = ['kkkkKkkkk', 'kkkkKkkkk', 'KKKKKKKKK']   # open on its lap
INK_POT = ['.a.', 'nnn', 'nnn']
BUBBLES = [         # bubblegum, growing: (grid, x, y)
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
GUM_SPLAT = [       # popped all over its face (head spans x28-37), a couple of drips
    '..PP.P.',
    '.PPPPPP',
    'PPqPPPP',
    'PPPPPPP',
    '.PPPPP.',
    '..P..P.',
]
THOUGHT = [
    '.WWWWW.',
    'WWWnnWW',
    'WWWWnWW',
    'WWWnWWW',
    'WWWWWWW',
    '.WWnWW.',
]
BULB = ['.YYY.', 'YYYYY', 'YYYYY', '.YYY.', '..a..', '..a..']


# -------------------------------------------------------------------- work
def read_frames():
    """At a bookshelf: take a book, read, turn pages, ponder, put it back, take another."""
    flips = [[(39, 28), (39, 27), (40, 26)], [(38, 27), (37, 27), (38, 26)]]
    STEP = {'reach': 5, 'return': 5, 'take': 2}
    script = [
        ('reach', 350), ('take', 300), ('read', 1000), ('flip0', 150), ('flip1', 150),
        ('read', 900), ('think', 900), ('flip0', 150), ('flip1', 150), ('read', 900), ('return', 350),
    ]
    out = []
    for colour, slot, reach in SHELF_BOOKS:
        closed = [colour * 2] * 4
        for step, duration in script:
            f = Frame(duration)
            reading = step in ('read', 'flip0', 'flip1')
            f.body(head_dy=1 if reading else 0, dx=STEP.get(step, 0))
            f.sprite(SHELF, SHELF_X, SHELF_Y, 'back')
            if step not in ('reach', 'return'):
                f.pts(slot, 'n', 'back')                # gap where the book was
            if step in ('reach', 'return'):
                f.arm('back', 'hang')
                f.arm('front', reach)                   # stepped up to the shelf
            elif step == 'take':
                f.arm('back', 'hang')
                f.sprite(closed, 38, 30)                # pulled in to the chest
                f.arm('front', (38, 33))
            elif step == 'think':
                f.arm('back', 'hang')
                f.sprite(closed, 35, 32)                # tucked under the arm
                f.arm('front', (38, 30), elbow=(37, 32))
                f.pts([(40, 26), (41, 24), (42, 22)], 'W')
            else:
                f.sprite([row.replace('X', colour) for row in OPEN_BOOK], 35, 29)
                if step.startswith('flip'):
                    f.pts(flips[int(step[-1])], 'k')
                # held up from underneath: a hand under each bottom corner
                f.arm('front', (40, 34), layer='back_arm')
                f.arm('back', (35, 34))
            out.append(f)
    return out


def think_frames():
    """Chin in hand, other arm propping the elbow: '?' ... then a lightbulb."""
    out = []
    for i in range(8):
        f = Frame({0: 600, 3: 500, 4: 700, 5: 500}.get(i, 280))
        perk = i in (5, 6)
        f.body(head_dy=-1 if perk else 0)
        if i == 4:   # tapping a foot
            f.pts(FRONT_FOOT, '.', 'body')
            f.pts([(35, 38), (36, 38), (37, 38)], 'G', 'body')
        f.arm('back', (34, 33), layer='held')                     # folded across the belly
        f.arm('front', (38, 30 - perk), elbow=(36, 33 - perk))         # elbow on it, chin in hand
        if 1 <= i <= 4:
            f.put(40, 27, 'W')
        if 2 <= i <= 4:
            f.sprite(['WW', 'WW'], 41, 24, 'fx')
        if i in (3, 4):
            f.sprite(THOUGHT, 42, 16, 'fx')
        if perk:
            f.sprite(BULB, 42, 15, 'fx')
            f.pts([(40, 15), (48, 15), (44, 13), (41, 19), (47, 19)] if i == 5
                  else [(39, 16), (49, 16), (44, 12)], 'W')
            f.light(44, 17, 9, BULB_LIGHT)
        out.append(f)
    return out


def chop_frames():
    """Two-handed axe: wind up, swing (blurred), split the log; lean the axe on the
    block, take a fresh log off the pile behind, set it on the block, take up the axe."""
    log = (47, 29)                                    # top-left of the log on the block
    steps = [
        ('ready', 380), ('windup', 260), ('blur1', 50), ('blur2', 50), ('hit', 170),
        ('split', 140), ('fallen', 360), ('lean', 260), ('grab', 320), ('carry', 260),
        ('place', 320), ('take', 220),
    ]
    out = []
    for step, duration in steps:
        f = Frame(duration)
        f.sprite(LOG_PILE, 16, 31, 'back')
        f.sprite(STUMP, 43, 35, 'back')
        on_block = step in ('ready', 'windup', 'blur1', 'blur2', 'place', 'take')
        if on_block:
            f.sprite(LOG, *log, 'back')
        if step == 'ready':
            f.body(legs='wide')
            f.arm('back', (36, 33))
            f.arm('front', (38, 30))
            axe(f, (36, 34), (41, 25), AXE_RIGHT, (41, 23))
        elif step == 'windup':
            f.body(legs='wide', head_dx=-1)
            f.arm('back', (34, 26))
            f.arm('front', (36, 25))
            axe(f, (37, 26), (32, 19), AXE_UP, (30, 16))
        elif step == 'blur1':
            f.body(legs='wide')
            f.pts(smear((37, 27), 11, 125, 70), 'v')
            f.arm('back', (34, 26))
            f.arm('front', (37, 25))
            axe(f, (37, 26), (41, 19), AXE_RIGHT, (41, 17))
        elif step == 'blur2':
            f.body(legs='wide', head_dy=1, head_dx=1)
            f.pts(smear((38, 28), 11, 95, 15), 'v')
            f.arm('back', (36, 30))
            f.arm('front', (40, 29))
            axe(f, (36, 31), (46, 26), AXE_DOWN, (46, 25))
        elif step in ('hit', 'split'):
            f.body(legs='wide', head_dy=1, head_dx=1, dx=1)          # leaning into it
            f.arm('back', (37, 33))
            f.arm('front', (41, 31))
            if step == 'hit':
                f.sprite(LOG, *log, 'back')
                f.pts([(48, 30), (49, 31), (48, 32)], 'n', 'back')         # the crack
                axe(f, (37, 33), (46, 28), AXE_DOWN, (46, 27))
                f.pts([(45, 25), (51, 26), (52, 28), (44, 27), (50, 24)], 'o')   # chips
            else:
                f.sprite(HALF, 45, 30, 'back')                             # halves tipping apart
                f.sprite(HALF, 50, 30, 'back')
                axe(f, (37, 33), (45, 31), AXE_DOWN, (45, 32))             # bitten into the block
                f.pts([(43, 28), (53, 29), (54, 32)], 'o')
        else:
            f.sprite(FALLEN, 36, 38, 'back')                               # halves on the ground
            f.sprite(FALLEN, 53, 38, 'front')
            if step == 'fallen':
                f.body(legs='wide', head_dy=1, dx=1)
                f.arm('back', (37, 33))
                f.arm('front', (41, 31))
                axe(f, (37, 33), (45, 31), AXE_DOWN, (45, 32))
            else:
                axe(f, (42, 39), (42, 34), AXE_STOOD, (40, 31), layer='front')   # stood against the block
                if step == 'lean':
                    f.body(dx=1)
                    f.arm('back', 'hang')
                    f.arm('front', (41, 35))
                elif step == 'grab':
                    f.body(legs='crouch', head_dx=-1)
                    f.arm('back', (24, 35))                                # behind, to the pile
                    f.arm('front', 'hang')
                elif step == 'carry':
                    f.body()
                    f.sprite(CARRIED, 34, 31, 'front')                     # hugged to the chest
                    f.arm('back', (34, 32))
                    f.arm('front', (40, 32))
                elif step == 'place':
                    f.body(legs='lunge', dx=5, head_dx=1)
                    f.arm('back', (41, 33))
                    f.arm('front', (46, 31))
                elif step == 'take':
                    f.body(head_dy=1, dx=1)
                    f.arm('back', 'hang')
                    f.arm('front', (41, 34))
        out.append(f)
    return out


def anvil_frames():
    """Behind the anvil, which stands in front of it: tongs hold a hot bar on it
    with the far hand, the hammer comes down onto it with the near one."""
    out = []
    poses = ['up', 'up', 'mid', 'hit', 'hit', 'mid', 'up', 'up']
    for i, pose in enumerate(poses):
        hit = pose == 'hit'
        f = Frame(110 if hit else 170)
        f.body(legs='wide')
        f.sprite(ANVIL, 25, 35, 'front')
        f.pts([(x, 34) for x in range(30, 37)], 'Y' if hit else 'R', 'front')   # the bar
        f.arm('back', (27, 34), layer='held')               # down its side to the tongs
        f.pts([(28, 34), (29, 34), (28, 33)], 'A', 'held')
        if pose == 'up':
            f.arm('front', (38, 27))
            f.path([(38, 26), (38, 23)], 'b', 'front_arm')
            f.sprite(['AAAA', 'AAAA'], 37, 21, 'front_arm')
        elif pose == 'mid':
            f.arm('front', (38, 30))
            f.path([(38, 29), (38, 27)], 'b', 'front_arm')
            f.sprite(['AAA', 'AAA'], 37, 25, 'front_arm')
        else:
            f.arm('front', (38, 33))
            f.put(37, 32, 'b', 'front_arm')
            f.sprite(['AAA', 'AAA'], 35, 32, 'front_arm')
            f.pts([(33, 31), (39, 31), (40, 33), (32, 32), (38, 29), (41, 31), (31, 33)] if i == 3
                  else [(39, 30), (41, 32), (32, 31), (40, 34)], 'Y')
            f.light(35, 34, 7 if i == 3 else 5, SPARK_LIGHT)
        out.append(f)
    return out


def weld_frames():
    """Behind a workbench in a welding mask, the piece on the bench in front of it:
    the far hand holds it, the near hand runs the torch along the seam."""
    spark_sets = [
        [(-1, -2), (1, -2), (0, -3), (-2, 0)],
        [(1, -2), (2, 0), (-2, -1), (1, -3)],
        [(-1, -3), (2, -1), (1, -2), (-3, -1)],
        [(2, -2), (-2, -2), (2, -1), (0, -3)],
    ]
    out = []
    for i in range(8):
        f = Frame(90)
        lit = i not in (3, 7)
        f.body()
        f.sprite(MASK, 31, 25, 'body')
        f.pts([(29, 28), (30, 28)], 'A', 'body')               # strap
        if lit:
            f.pts([(33, 28), (34, 28)], 'C', 'body')           # visor catches the arc
        f.sprite(BENCH, 24, 35, 'front')
        f.sprite(['aaaaaaa', 'AAAAAAA'], 28, 33, 'front')
        tip_x = 30 + min(3, (i * 3) // 6)
        f.pts([(x, 33) for x in range(29, tip_x)], 'R', 'front')
        f.arm('back', (27, 34), layer='held')                  # holding the piece down
        f.arm('front', (tip_x + 3, 32))
        f.pts([(tip_x + 2, 32), (tip_x + 1, 32)], 'A', 'front_arm')   # torch nozzle
        if lit:
            f.put(tip_x, 32, 'C' if i % 2 == 0 else 'W')
            f.pts([(tip_x + dx, 32 + dy) for dx, dy in spark_sets[i % 4]], 'Y')
            f.light(tip_x, 32, 7 if i % 2 == 0 else 5, ARC_LIGHT)
        out.append(f)
    return out


def write_frames():
    """Sat with a big book open on its lap, in front of its belly: the far hand
    steadies it, the near hand writes; quill to its lips to ponder, a dip in the ink."""
    out = []
    strokes = [0, 1, 2, 1, 'chin', 0, 1, 2, 'dip']
    for i, st in enumerate(strokes):
        f = Frame({'chin': 900, 'dip': 450}.get(st, 200))
        f.body(legs='sit')
        f.sprite(INK_POT, 41, 37, 'front')
        f.sprite(LAP_BOOK, 29, 35)
        written = min(i + 1, 6)
        f.pts([(30 + k, 36) for k in range(min(written, 3))], 'x', 'held')
        f.pts([(34 + k, 36) for k in range(max(0, written - 3))], 'x', 'held')
        f.arm('back', (28, 36), layer='held')                     # steadying the book
        if st == 'chin':
            f.arm('front', (37, 33))
            f.path([(38, 32), (40, 30)], 'k', 'front_arm')
        elif st == 'dip':
            f.arm('front', (40, 36))
            f.path([(42, 37), (39, 34)], 'k', 'front_arm')        # nib down in the pot
        else:
            hx = 35 + st
            f.arm('front', (hx, 36))
            f.put(hx - 1, 36, 'n', 'front_arm')                  # nib on the page
            f.path([(hx, 35), (hx + 2, 33)], 'k', 'front_arm')
        out.append(f)
    return out


# -------------------------------------------------------------------- idle
def idle_frames():
    """Just stood about: breathing, blinking, the odd ear twitch."""
    poses = [
        ({}, 900), ({'blink': True}, 110), ({}, 1300), ({'head_dy': 1}, 800),
        ({}, 1000), ({'twitch': True}, 160), ({}, 900), ({'blink': True}, 110),
    ]
    out = []
    for kw, duration in poses:
        f = Frame(duration)
        f.body(**kw)
        f.arm('back', 'hang')
        f.arm('front', 'hang')
        out.append(f)
    return out


def pockets_frames():
    """Hands in pockets, flicking a pebble up with a toe."""
    feet = {
        'rest': FRONT_FOOT,
        'back': [(34, 38), (35, 38), (35, 39)],
        'kick': [(37, 37), (38, 37), (37, 38)],
    }
    steps = [   # (head down, foot, pebble, duration)
        (0, 'rest', (40, 39), 1600),
        (1, 'rest', (40, 39), 700),
        (1, 'back', (40, 39), 220),
        (1, 'kick', (40, 37), 100),
        (1, 'rest', (41, 35), 110),
        (1, 'rest', (41, 34), 140),
        (1, 'rest', (40, 36), 110),
        (1, 'rest', (40, 39), 800),
    ]
    out = []
    for head, foot, (px, py), duration in steps:
        f = Frame(duration)
        f.body(head_dy=head)
        f.pts(FRONT_FOOT, '.', 'body')
        f.pts(feet[foot], 'G', 'body')
        f.arm('back', 'pocket')
        f.arm('front', 'pocket')
        f.pts([(px, py), (px + 1, py)], 'e', 'front')
        out.append(f)
    return out


def gum_frames():
    """Hands in pockets chewing gum: blow a bubble, bigger, bigger... pop, all over its face."""
    steps = [
        ('chew', 300), ('lips', 300), ('chew', 300), ('lips', 300),
        (0, 260), (1, 260), (2, 320), (3, 600),
        ('pop', 90), ('splat', 1500),
    ]
    out = []
    for step, duration in steps:
        f = Frame(duration)
        f.body()
        f.arm('back', 'pocket')
        f.arm('front', 'pocket')
        if step == 'lips' or isinstance(step, int):
            f.put(37, 30, 'p', 'body')               # pursed
        if step == 'lips':
            f.put(38, 30, 'P')                       # gum showing between chews
        if isinstance(step, int):
            rows, x, y = BUBBLES[step]
            f.sprite(rows, x, y, 'fx')
        elif step == 'pop':
            f.pts([(37, 24), (41, 23), (45, 26), (46, 30), (44, 34), (40, 34), (35, 26)], 'P')
            f.pts([(39, 25), (44, 29), (42, 32)], 'q')
            f.sprite(['.PPP', 'PPPP', '.PP.'], 36, 28, 'fx')
        elif step == 'splat':
            f.sprite(GUM_SPLAT, 31, 27, 'fx')
        out.append(f)
    return out


# A quaver, drifting up from a whistling goblin.
NOTE = ['..kkk', '..k.k', '..k..', 'kkk..', 'kkk..']
# Where a note is on each frame after it's whistled (x, y of its top left).
NOTE_PATH = [(41, 22), (42, 18), (44, 14), (45, 10)]


def whistle_frames():
    """Stood about whistling a little tune: lips pursed, head bobbing along,
    toe tapping, notes drifting up and away."""
    foot_up = [(35, 38), (36, 37), (37, 37)]
    out = []
    for i in range(8):
        f = Frame(230)
        bob = i % 2
        f.body(head_dy=bob, blink=i in (5, 6))
        f.pts([(37, 30 + bob), (38, 30 + bob)], 'p', 'body')  # pursed, puckered out a little
        if bob:
            f.pts(FRONT_FOOT, '.', 'body')
            f.pts(foot_up, 'G', 'body')
        f.arm('back', 'pocket')
        f.arm('front', 'hang')
        # Two notes in the air at once, half a bar apart.
        for start in (0, 4):
            step = (i - start) % 8
            if step < len(NOTE_PATH):
                x, y = NOTE_PATH[step]
                f.sprite(NOTE, x + (step % 2), y, 'fx')
        out.append(f)
    return out


# A marshmallow's flames, flickering between two shapes.
MALLOW_FLAMES = [['.Y.', 'YRY', '.R.'], ['Y.Y', '.YR', '.R.']]


def marshmallow_frames():
    """Toasting a marshmallow on a stick held out in front, turning it golden.
    Now and then it catches fire: a quick puff to blow it out, a wisp of smoke,
    and it's charred. A fresh one goes on."""
    hand = (39, 33)
    steps = [   # (marshmallow, flame, puff, stick wiggle, duration)
        ('k', None, False, 0, 450), ('k', None, False, 1, 450),
        ('k', None, False, 0, 450), ('k', None, False, 1, 450),
        ('m', None, False, 0, 450), ('m', None, False, 1, 380),
        ('m', 0, False, 0, 130), ('R', 1, False, 0, 130),
        ('R', 0, False, 0, 130), ('R', 1, False, 0, 130),
        ('R', 0, True, 0, 160), ('A', None, True, 0, 220),
        ('A', 'smoke', False, 0, 500), ('A', None, False, 0, 900),
    ]
    out = []
    for mallow, flame, puff, wiggle, duration in steps:
        f = Frame(duration)
        f.body()
        f.arm('back', 'hang')
        tip = (46, 28 + wiggle)
        f.path([hand, tip], 'b', 'held')                       # the stick
        f.arm('front', hand)
        x, y = tip
        f.pts([(x + dx, y + dy) for dx in (0, 1, 2) for dy in (-2, -1, 0)], mallow, 'front')
        if puff:
            f.put(37, 30, 'p', 'body')                         # blowing it out
            f.pts([(40, 29), (42, 28)], 'v', 'fx')
        if flame == 'smoke':
            f.pts([(x + 1, y - 4), (x + 2, y - 6), (x + 1, y - 8)], 'v', 'fx')
        elif flame is not None:
            f.sprite(MALLOW_FLAMES[flame], x + (flame % 2), y - 5, 'fx')
            f.light(x + 1, y - 3, 6 if flame == 0 else 5, SPARK_LIGHT)
        out.append(f)
    return out


def sit_frames():
    """Sat on the ground, legs out, tapping its toes."""
    poses = [
        ({}, False, 1300), ({'blink': True}, False, 110), ({}, False, 1000), ({}, True, 260),
        ({}, False, 260), ({}, True, 260), ({}, False, 1200), ({'head_dy': 1}, False, 900),
    ]
    out = []
    for kw, tap, duration in poses:
        f = Frame(duration)
        f.body(legs='sit_tap' if tap else 'sit', **kw)
        f.arm('back', 'hang')                        # hand on the ground
        f.arm('front', (38, 36))                     # hand on the knee
        out.append(f)
    return out


# ------------------------------------------------------------------- dance
def dance_frames():
    """Round the fire (the loading screen): hopping foot to foot, both arms
    flung about any old how. The app moves it round in a circle."""
    # The near hand stays out to the side and below the eyes: thrown up any
    # higher, the arm would cross its face.
    steps = [   # (legs, hop up, head nod, far hand, near hand, near elbow)
        ('hop_back', 0, 0, (25, 27), (40, 29), None),
        ('hop_back', -2, 0, (26, 26), (40, 28), None),
        ('stand', 0, 1, (25, 30), (40, 30), (38, 32)),
        ('hop_front', -1, 0, (25, 28), (40, 27), None),
        ('hop_front', 0, 0, (26, 26), (41, 29), None),
        ('hop_front', -2, 0, (25, 29), (40, 28), None),
        ('stand', 0, 1, (26, 26), (40, 31), None),
        ('hop_back', -1, 0, (24, 29), (40, 27), None),
    ]
    out = []
    for i, (legs, up, nod, far, near, elbow) in enumerate(steps):
        f = Frame(120)
        f.body(legs=legs, dy=up, head_dy=nod, blink=i == 5)
        f.arm('back', (far[0], far[1] + up))
        f.arm('front', (near[0], near[1] + up), elbow=elbow and (elbow[0], elbow[1] + up))
        out.append(f)
    return out


# ------------------------------------------------------------------- handled
# Picked up by the scruff of its tunic and dropped again (the thread view's
# GoblinGrab). The scruff, the point it hangs from, is the back of the
# collar: (29.5, 32), the same in every frame (GoblinSheet.goblinScruff).
def dangle_frames():
    """Held up by the scruff: hanging limp, blinking, the odd little kick."""
    poses = [
        ('dangle', {}, 1000), ('dangle', {'blink': True}, 110), ('dangle', {}, 700),
        ('dangle_kick', {}, 180), ('dangle', {}, 160), ('dangle_kick', {}, 180),
        ('dangle', {}, 900), ('dangle', {'twitch': True}, 160),
    ]
    out = []
    for legs, kw, duration in poses:
        f = Frame(duration)
        f.body(legs=legs, **kw)
        f.arm('back', (27, 35))                      # arms hanging straight down
        f.arm('front', (36, 35))
        out.append(f)
    return out


def fall_frames():
    """Dropped: arms up and flailing, legs all over the place."""
    out = []
    for legs, far, near in (('wide', (25, 27), (38, 27)), ('hop_front', (26, 26), (37, 26))):
        f = Frame(90)
        f.body(legs=legs)
        f.arm('back', far)
        f.arm('front', near)
        out.append(f)
    return out


def land_frames():
    """Hitting the ground: squashed down, arms out for balance."""
    f = Frame(260)
    f.body(legs='crouch')
    f.arm('back', (25, 33))
    f.arm('front', (39, 33))
    return [f]


HANDLED = [
    ('dangle', dangle_frames),
    ('fall', fall_frames),
    ('land', land_frames),
]


WORK = [
    ('read', read_frames),
    ('think', think_frames),
    ('chop', chop_frames),
    ('anvil', anvil_frames),
    ('weld', weld_frames),
    ('write', write_frames),
]

IDLE = [
    ('idle', idle_frames),
    ('pockets', pockets_frames),
    ('whistle', whistle_frames),
    ('gum', gum_frames),
    ('marshmallow', marshmallow_frames),
    ('sit', sit_frames),
    ('dance', dance_frames),
]
