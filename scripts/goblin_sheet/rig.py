"""The goblin rig: a body with named leg stances, arms hung off its shoulders,
and layers so props and arms can sit behind or in front of it.

A frame is drawn at 1x into layers, bottom to top:

  back       scenery behind the goblin (a bookshelf, a chopping block)
  back_arm   the far arm: hidden where it passes behind the body
  body       head, tunic and legs
  held       things held in front of the body (a book, an axe)
  front_arm  the near arm
  front      scenery in front of the goblin (an anvil, a workbench)
  fx         sparks, bubbles, thoughts

Each layer is remastered on its own and then stacked (see remaster.render).
Coordinates are frame pixels at 1x: the goblin faces right, its feet on y=39.
"""

import math

from .palette import BODY, BODY_X, BODY_Y, FS, PAL

LAYERS = ('back', 'back_arm', 'body', 'held', 'front_arm', 'front', 'fx')

# Leg stances: (grid, x, y). The body sinks by SINK rows to sit on them.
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
CROUCH = [
    '.bbbbbbbbbb',
    '.bbb....bbb',
    'GGG.....GGG',
]
SIT = [             # on the ground, legs out front, toes up
    '............G',
    '.......bbb..G',
    'bbbbbbbbbbb',
    'bbbbbbbbbbbb',
]
HOP_BACK = [        # on the front foot, back foot kicked up behind
    '.bbbbbbbbb',
    '.bbbbbbbbbb',
    'bbbb....bbb',
    'GG.......GG',
    '..........G',
]
HOP_FRONT = [       # on the back foot, front foot kicked up in front
    '.bbbbbbbbb',
    '.bbbbbbbbbb',
    '.bbbb....bbb',
    '..GG......GG',
    '..G.........',
]
SIT_TAP = [         # ... toes tapping
    '',
    '.......bbb..GG',
    'bbbbbbbbbbb',
    'bbbbbbbbbbbb',
]
DANGLE = [          # held up off the ground: legs hanging, toes pointing down
    '.bbbbbbbbb',
    '..bbbbbbbb',
    '..bbb..bbb',
    '...G....G',
    '...G....G',
    '...G....G',
]
DANGLE_KICK = [     # ... the front leg kicked out
    '.bbbbbbbbb',
    '..bbbbbbbbb',
    '..bbb...bbb',
    '...G.....GG',
    '...G......G',
    '...G',
]
LEGS = {
    'stand': (BODY[10:], BODY_X, 35),
    'wide': (WIDE, BODY_X, 35),
    'lunge': (LUNGE, BODY_X, 35),
    'crouch': (CROUCH, BODY_X, 37),
    'sit': (SIT, 28, 36),
    'sit_tap': (SIT_TAP, 28, 36),
    'hop_back': (HOP_BACK, BODY_X, 35),
    'hop_front': (HOP_FRONT, BODY_X, 35),
    'dangle': (DANGLE, BODY_X, 35),
    'dangle_kick': (DANGLE_KICK, BODY_X, 35),
}
SINK = {'crouch': 2, 'sit': 3, 'sit_tap': 3}

# Where the arms join the body (before it sinks or steps).
SHOULDERS = {'back': (28, 31), 'front': (35, 31)}
# Reaching forward, the far shoulder rolls round towards the front (still
# hidden behind the body), so the far hand can show past the belly.
REACH_FROM = {'back': (30, 31), 'front': (35, 31)}
# Arms start at their own shoulder: the near arm off the front, the far arm off the
# back. Don't nod the head onto the shoulder line or the arm seems to grow from the chin.
# Longest an arm may be, shoulder to hand via the elbow. Longer arms read as worms:
# move the prop in, or step the goblin towards it (body(dx=...)).
REACH = 6.5

# Arm presets, hung from SHOULDERS: points relative to the shoulder; the last is the hand.
ARMS = {
    'hang': {'back': [(0, 1), (-1, 2), (-1, 3)], 'front': [(1, 1), (1, 3)]},
    'pocket': {'back': [(-1, 1), (-1, 2), (0, 3)], 'front': [(1, 1), (1, 2), (0, 3)]},
}

# The front foot when standing, for kicks and taps.
FRONT_FOOT = [(35, 38), (36, 38), (36, 39)]


def line(p0, p1):
    (x0, y0), (x1, y1) = p0, p1
    steps = max(abs(x1 - x0), abs(y1 - y0), 1)
    return [(int(x0 + (x1 - x0) * i / steps + 0.5), int(y0 + (y1 - y0) * i / steps + 0.5))
            for i in range(steps + 1)]


class Frame:
    def __init__(self, duration):
        self.duration = duration
        self.layers = {name: {} for name in LAYERS}
        self.lights = []      # (x, y, radius, rgb): lit up by the remaster
        self.sink = 0
        self.dx = 0

    # ---- drawing -------------------------------------------------------
    def put(self, x, y, c, layer='fx'):
        """Set one pixel; '.' clears it."""
        px = self.layers[layer]
        if c == '.':
            px.pop((x, y), None)
        elif 0 <= x < FS and 0 <= y < FS:
            px[(x, y)] = c

    def pts(self, pts, c, layer='fx'):
        for x, y in pts:
            self.put(x, y, c, layer)

    def path(self, points, c, layer='fx'):
        """Straight lines through each point in turn (tools, sticks, rays)."""
        for a, b in zip(points, points[1:]):
            self.pts(line(a, b), c, layer)
        if len(points) == 1:
            self.put(*points[0], c, layer)

    def sprite(self, rows, x, y, layer='held'):
        """A little grid of palette letters; '.' is see-through."""
        for dy, row in enumerate(rows):
            for dx, c in enumerate(row):
                if c != '.':
                    self.put(x + dx, y + dy, c, layer)

    def light(self, x, y, radius, rgb):
        self.lights.append((x, y, radius, rgb))

    # ---- the goblin ----------------------------------------------------
    def body(self, legs='stand', head_dy=0, head_dx=0, blink=False, twitch=False, eyes=None, dx=0, dy=0):
        """Head and tunic over a leg stance. head_dy/head_dx nod or lean the head;
        dx/dy move the whole goblin (and its shoulders): a step, or a hop off the ground."""
        self.sink = SINK.get(legs, 0) + dy
        self.dx = dx
        for ry, row in enumerate(BODY[:10]):
            head = ry < 6
            for rx, c in enumerate(row):
                if c == '.':
                    continue
                if c == 'W' and blink:
                    c = 'L' if ry == 4 else 'G'
                elif c == 'W' and eyes:
                    c = eyes
                x = BODY_X + rx + dx + (head_dx if head else 0)
                y = BODY_Y + ry + self.sink + (head_dy if head else 0)
                self.put(x, y, c, 'body')
        grid, lx, ly = LEGS[legs]
        self.sprite(grid, lx + dx, ly + dy, 'body')
        if twitch:
            # back ear flicks out
            hx, hy = BODY_X + dx + head_dx, BODY_Y + head_dy + self.sink
            self.put(hx, hy, '.', 'body')
            self.put(hx - 1, hy, 'G', 'body')
            self.put(hx - 1, hy + 1, 'G', 'body')

    def shoulder(self, side, reaching=False):
        x, y = (REACH_FROM if reaching else SHOULDERS)[side]
        return x + self.dx, y + self.sink

    def arm(self, side, hand, elbow=None, layer=None):
        """An arm: shoulder -> (elbow) -> hand, two straight pieces at most.

        hand is a frame point, or a preset name for a stock pose ('hang', 'pocket').
        The far ('back') arm is drawn behind the body unless given another layer.
        """
        layer = layer or f'{side}_arm'
        if isinstance(hand, str):
            sx, sy = self.shoulder(side)
            self.path([(sx, sy), *[(sx + dx, sy + dy) for dx, dy in ARMS[hand][side]]], 'G', layer)
            return
        # Drawn behind the body, the far shoulder can roll forward out of sight; drawn
        # in front, every arm comes off its own side.
        reaching = layer == 'back_arm'
        points = [self.shoulder(side, reaching), *([elbow] if elbow else []), hand]
        length = sum(math.dist(a, b) for a, b in zip(points, points[1:]))
        if length > REACH:
            raise ValueError(f'{side} arm to {hand} is {length:.1f}px (most is {REACH}): '
                             'bring the prop closer or step the goblin towards it')
        self.path(points, 'G', layer)

    def grids(self):
        """Non-empty layers, bottom to top, as FS x FS grids of rgb."""
        out = []
        for name in LAYERS:
            px = self.layers[name]
            if px:
                g = [[None] * FS for _ in range(FS)]
                for (x, y), c in px.items():
                    g[y][x] = PAL[c]
                out.append(g)
        return out

    def dump(self):
        """The frame flattened as text, for debugging poses."""
        flat = {}
        for name in LAYERS:
            flat.update(self.layers[name])
        ys = [y for _, y in flat] or [0]
        return '\n'.join(f'{y:2d} ' + ''.join(flat.get((x, y), '.') for x in range(16, 56))
                         for y in range(min(ys), max(ys) + 1))
