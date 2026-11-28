"""1x art -> RES x art.

Each layer of a frame is remastered on its own (a Scale2x pass to smooth the
shapes, then shading, a selective outline, pupils, a mouth and a belt drawn at
the finer resolution) and the layers are stacked, so an arm in front of the
body gets its own outline. Light from sparks is added last, over the stack.
"""

from PIL import Image

from .palette import FS, PAL, RES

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
NO_OUTLINE = {PAL['Y'], PAL['C'], PAL['R'], PAL['v']}   # sparks, weld arc, hot metal, blur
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


def remaster_grid(g, sleeping=False):
    """One 1x layer (FS x FS grid of rgb or None) -> (RES x colours, RES x materials).

    Materials are the 1x colour each fine pixel came from, None for outline and empty.
    """
    assert RES == 2, 'remaster_grid is written for Scale2x'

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

    tunic_tones = set(RAMPS[TUNIC])
    for y in range(W):
        for x in range(W):
            if res[y][x] in tunic_tones:
                # Only the tunic may use its tones, or the runtime re-tint would catch it too.
                near = {hat(x + dx, y + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)}
                assert TUNIC in near, f'tunic tone {res[y][x]} outside the tunic at {x},{y}'
    return res, h


def grid_of(tile):
    px = tile.load()
    return [[(px[x, y][:3] if px[x, y][3] else None) for x in range(FS)] for y in range(FS)]


def render(grids, lights=(), sleeping=False):
    """Remaster each layer, stack them bottom to top, then light the result."""
    W = FS * RES
    res = [[None] * W for _ in range(W)]
    solid = [[False] * W for _ in range(W)]
    for g in grids:
        colours, h = remaster_grid(g, sleeping)
        for y in range(W):
            for x in range(W):
                if colours[y][x] is not None:
                    res[y][x] = colours[y][x]
                    solid[y][x] = h[y][x] is not None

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
                elif c not in tunic_tones and solid[y][x]:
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
            p[x, y] = c + (255,)
    return img
