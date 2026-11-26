/**
 * The bottom bar as a ramshackle medieval wall, in pixel art: lumpy stones in
 * uneven courses, moss and ivy. Its top is never level: it humps up past the
 * bar's edge here and there, and in a couple of spots it has fallen in and
 * been patched with boards. Where things sit on it (the orbs, the buttons)
 * it stands at the bar's edge.
 *
 * Everything is seeded from a pixel's position, so the same wall comes back
 * every time it's drawn (and a resize only adds or trims wall at the ends).
 */

/** Spans (css px from the left) where the wall stands at full height. */
export type WallKeep = Array<{ from: number; to: number }>;

const palette = {
    // The forest floor behind (the ground layer's own greys and greens).
    ground: ['#404040', '#484848', '#3c403c', '#444844', '#3a3d38'],
    groundDeep: '#303430',
    groundDark: '#262a26',
    // Stones: each its own weathered grey.
    stones: ['#6b6a63', '#5f5f58', '#74726a', '#58584f', '#66655b', '#615e55', '#6f6d62'],
    mortar: '#221f1b',
    crack: '#2c2924',
    // Moss and ivy.
    moss: ['#3c5626', '#4d6b2f', '#5d7f37'],
    mossLight: '#73963f',
    ivyStem: '#2f4a1f',
    ivyLeaf: ['#3f6a24', '#4f7a2a', '#6a9a3a'],
    // Boards nailed over the holes.
    plank: '#6e4a2c',
    plankLight: '#8d6239',
    plankDark: '#4a301c',
    plankGrain: '#5a3b22',
    nail: '#1c1a19',
};

function hash(x: number, y: number, salt = 0): number {
    let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
}

/** Smooth 1D noise, 0..1. */
function noise1(x: number, salt: number): number {
    const i = Math.floor(x);
    const f = x - i;
    const t = f * f * (3 - 2 * f);
    return hash(i, 0, salt) * (1 - t) + hash(i + 1, 0, salt) * t;
}

function shade(hex: string, amount: number): string {
    const n = Number.parseInt(hex.slice(1), 16);
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
    const r = clamp(((n >> 16) & 255) * (1 + amount));
    const g = clamp(((n >> 8) & 255) * (1 + amount));
    const b = clamp((n & 255) * (1 + amount));
    return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export type WallOptions = {
    /** How far (css px) the canvas reaches above the bar, for the wall's humps. */
    overhang?: number;
    /** How wide (css px) a fallen-in hole is: about an orb's width. */
    holeWidth?: number;
};

/**
 * Draw the wall into `canvas`, `width`×`height` css px at `scale` css px per
 * art pixel, level with the bar's edge across the `keep` spans.
 */
export function drawStoneWall(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    scale: number,
    keep: WallKeep,
    { overhang = 0, holeWidth = 96 }: WallOptions = {},
) {
    const W = Math.ceil(width / scale);
    const H = Math.ceil(height / scale);
    const above = Math.ceil(overhang / scale);
    canvas.width = W;
    canvas.height = H + above;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${(H + above) * scale}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Row 0 is the bar's top edge; the overhang is above it (negative rows).
    const plot = (x: number, y: number, color: string) => {
        if (y < -above || y >= H || x < 0 || x >= W) {
            return;
        }
        ctx.fillStyle = color;
        ctx.fillRect(x, y + above, 1, 1);
    };

    // ----- The top of the wall -----
    // How much each column is held level (1 within a kept span, easing off
    // beside it). Elsewhere it humps up past the bar's edge in places.
    const ramp = 9;
    const held = (x: number) => {
        const px = x * scale;
        let best = 0;
        for (const span of keep) {
            const outside = px < span.from ? span.from - px : px > span.to ? px - span.to : 0;
            best = Math.max(best, 1 - outside / (ramp * scale));
        }
        return Math.max(0, best);
    };

    // ----- The holes: at most two, about an orb wide, not mirrored -----
    // One in the outer part of the leftmost free stretch, one in the inner
    // part of the rightmost, so they sit at different distances from the
    // middle. A stretch too short for one gets none.
    const spans = [...keep].sort((a, b) => a.from - b.from);
    const free: Array<{ from: number; to: number }> = [];
    for (let i = 0; i + 1 < spans.length; i += 1) {
        free.push({ from: spans[i]!.to + ramp * scale, to: spans[i + 1]!.from - ramp * scale });
    }
    // The two holes differ: one fell in as a rounded bowl, the other split
    // open along a crack, jagged and lopsided, deepest off to one side.
    type Hole = { from: number; to: number; kind: 'bowl' | 'crack'; deepAt: number };
    const holes: Hole[] = [];
    const placeHole = (stretch: { from: number; to: number } | undefined, at: number, kind: Hole['kind']) => {
        const span = kind === 'crack' ? holeWidth * 0.85 : holeWidth;
        if (!stretch || stretch.to - stretch.from < span * 1.2) {
            return;
        }
        const left = stretch.from + (stretch.to - stretch.from - span) * at;
        holes.push({
            from: Math.round(left / scale),
            to: Math.round((left + span) / scale),
            kind,
            deepAt: 0.3 + hash(holes.length, 3, 14) * 0.15,
        });
    };
    placeHole(free[0], 0.25, 'bowl');
    if (free.length > 1) {
        placeHole(free[free.length - 1], 0.3, 'crack');
    }
    const holeDepth = (x: number) => {
        for (const hole of holes) {
            if (x < hole.from || x > hole.to) {
                continue;
            }
            const t = (x - hole.from) / (hole.to - hole.from);
            if (hole.kind === 'bowl') {
                // Deepest in the middle, broken off in steps.
                const bowl = Math.sin(t * Math.PI) ** 0.6;
                const block = Math.floor(x / 3);
                return Math.round(bowl * (H * 0.66 + hash(block, 1, 14) * 3) + hash(block, 2, 14) * 2);
            }
            // A lopsided V: steep on one side, a long broken slope on the
            // other, with big jagged teeth and a narrow split at the bottom.
            const v = t < hole.deepAt ? t / hole.deepAt : (1 - t) / (1 - hole.deepAt);
            const tooth = Math.floor(x / 2);
            const jag = (hash(tooth, 1, 15) - 0.5) * 7 * Math.min(1, v * 2.5);
            const split = Math.abs(t - hole.deepAt) < 0.05 ? 5 : 0;
            return Math.round(v ** 1.3 * H * 0.7 + jag + split);
        }
        return -Infinity;
    };

    const top: number[] = [];
    let blockStart = 0;
    let blockTop = 0;
    for (let x = 0; x < W; x += 1) {
        // A new lump every 2-5 columns.
        if (x === 0 || x - blockStart >= 2 + Math.floor(hash(blockStart, 7, 11) * 4)) {
            blockStart = x;
            const level = Math.round((noise1(x / 7, 17) - 0.5) * 2.2 + (hash(x, 9, 13) < 0.3 ? 1 : 0));
            // Humps rising past the bar's edge, overlapping the scene a little.
            const hump = noise1(x / 22, 5);
            const rise = hump > 0.5 ? -Math.round((hump - 0.5) * 11 + hash(x, 4, 5) * 1.5) : 0;
            const k = held(x);
            blockTop = Math.round(k * level + (1 - k) * (level + rise));
        }
        top.push(Math.max(1 - above, Math.min(H - 6, Math.max(blockTop, holeDepth(x)))));
    }

    // ----- The ground behind, seen through the holes, in their shadow -----
    for (let x = 0; x < W; x += 1) {
        for (let y = 0; y < top[x]!; y += 1) {
            const patch = noise1(x / 6 + y * 0.37, 21) * 0.7 + hash(x >> 2, y >> 1, 22) * 0.3;
            let color = patch < 0.18
                ? palette.groundDeep
                : palette.ground[Math.min(palette.ground.length - 1, Math.floor(patch * palette.ground.length))]!;
            // Darker the deeper into the hole, darkest against the stone.
            color = y >= top[x]! - 1 ? '#141713' : shade(color, -0.35 - 0.25 * Math.min(1, y / 12));
            plot(x, y, color);
        }
    }

    // ----- The stones -----
    // Courses of uneven depth whose joints wander; in each, stones of all
    // sizes, each sitting a little high or low, with its own bitten-off
    // corners, so no two are the same block.
    const joints: number[] = [-above - 2];
    while (joints[joints.length - 1]! < H + 8) {
        const c = joints.length;
        joints.push(joints[joints.length - 1]! + 5 + Math.floor(hash(c, 0, 41) * 4));
    }
    const courses = joints.length - 1;
    const courseTop = (c: number, x: number) => joints[c]! + Math.round((noise1(x / 8, 40 + c) - 0.5) * 2.4);
    const stoneStarts: number[][] = [];
    for (let c = 0; c < courses; c += 1) {
        const starts: number[] = [];
        let at = -Math.floor(hash(c, 0, 50) * 14);
        let i = 0;
        while (at < W + 20) {
            starts.push(at);
            at += 7 + Math.floor(hash(c, i, 51) * 11);
            i += 1;
        }
        stoneStarts.push(starts);
    }
    const stoneAt = (c: number, x: number) => {
        const starts = stoneStarts[c]!;
        let i = 0;
        while (i + 1 < starts.length && starts[i + 1]! <= x) {
            i += 1;
        }
        return { index: i, from: starts[i]!, to: (starts[i + 1] ?? W + 20) - 1 };
    };

    for (let x = 0; x < W; x += 1) {
        for (let y = top[x]!; y < H; y += 1) {
            // Which course, and which stone in it.
            let c = 0;
            while (c + 1 < courses && courseTop(c + 1, x) <= y) {
                c += 1;
            }
            const rowFrom = courseTop(c, x);
            const rowTo = courseTop(c + 1, x) - 1;
            const stone = stoneAt(c, x);
            const id = stone.index * 31 + c;
            // Each stone sits a little high or low in its course.
            const lift = hash(id, 1, 60) < 0.35 ? 1 : 0;
            const sink = hash(id, 2, 60) < 0.35 ? 1 : 0;
            const u = x - stone.from;
            const v = y - rowFrom - lift;
            const w = stone.to - stone.from;
            const h = rowTo - rowFrom - lift - sink;
            // Rounded, lumpy corners: each stone bites off its own, bigger
            // on some corners than others.
            const biteTop = 1 + Math.floor(hash(id, 3, 60) * 3);
            const biteBottom = 1 + Math.floor(hash(id, 4, 60) * 3);
            const cornerU = Math.min(u, w - u);
            const bite = v < h / 2 ? biteTop : biteBottom;
            const cornerV = Math.min(v, h - v);
            const outside = v < 0 || v > h;
            const inCorner = cornerU + cornerV < bite;
            const joint = v === 0 || u === 0;
            if (outside || joint || inCorner) {
                // Mortar, with moss tucked into it here and there.
                const mossy = noise1(x / 5 + c * 3.1, 75) > 0.62 && hash(x, y, 76) < 0.6;
                plot(x, y, mossy ? palette.moss[Math.floor(hash(x, y, 77) * 2)]! : palette.mortar);
                continue;
            }
            const base = palette.stones[Math.floor(hash(id, 5, 61) * palette.stones.length)]!;
            // Lit from the top left, shadowed below and right, and a little
            // darker towards its foot.
            let color = shade(base, -0.12 * (v / Math.max(1, h)));
            if (v === 1 || u === 1 || cornerU + cornerV === bite) {
                color = v <= h / 2 ? shade(base, 0.18) : shade(base, -0.22);
            } else if (v === h || u === w || v === h - 1 && u > w / 2) {
                color = shade(base, -0.3);
            } else {
                const n = hash(x, y, 62);
                color = n < 0.06 ? shade(base, -0.16) : n > 0.95 ? shade(base, 0.12) : color;
            }
            // The odd crack.
            if (hash(id, 6, 63) < 0.16 && u === Math.floor(w / 2) + (v % 2) && v > 1 && v < h) {
                color = palette.crack;
            }
            plot(x, y, color);
        }
    }

    // ----- The broken top edge: lit stone, with moss draped over it -----
    for (let x = 0; x < W; x += 1) {
        const t = top[x]!;
        const clump = noise1(x / 4, 71);
        if (clump > 0.48) {
            // A clump of moss hanging over the edge, ragged underneath.
            const depth = 1 + Math.floor((clump - 0.48) * 9 + hash(x, 1, 72) * 1.5);
            for (let y = t; y < Math.min(H, t + depth); y += 1) {
                const light = y === t || (y === t + 1 && hash(x, y, 73) < 0.5);
                plot(x, y, light ? palette.mossLight : palette.moss[(x + y) % 2 === 0 ? 1 : 2]!);
            }
            if (t + depth < H) {
                plot(x, t + depth, palette.moss[0]!);
            }
        } else {
            plot(x, t, shade(palette.stones[2]!, 0.2));
        }
    }

    // ----- Boards plugging the holes -----
    // Every board reaches past the hole onto stone at both ends, so its
    // nails go into the wall. The bowl is boarded up with three, stacked
    // and roughly level; the crack has one across its top and one slanting
    // across the split, wall to wall.
    const boardDepth = 8;
    /** Draw a board whose top edge runs from (from, y) at `slope`. */
    const board = (from: number, to: number, y: number, slope: number, seed: number) => {
        const tone = (hash(seed, 0, 116) - 0.5) * 0.24;
        const edgeAt = (x: number) => Math.round(y + slope * (x - from));
        const knot = from + Math.floor((to - from) * (0.25 + hash(seed, 1, 116) * 0.5));
        for (let x = from; x <= to; x += 1) {
            const e = edgeAt(x);
            const end = x === from || x === to;
            // Its shadow, then the board: lit top edge, grain, dark underside.
            plot(x + 1, e + boardDepth, palette.mortar);
            plot(x, e, end ? palette.plankDark : shade(palette.plankLight, tone));
            for (let r = 1; r < boardDepth - 1; r += 1) {
                // Long streaks along the board, each row's at its own spots.
                const grain = noise1((x + r * 7) / 4, 117 + seed + r) > 0.72;
                plot(x, e + r, end ? shade(palette.plank, -0.2) : grain ? palette.plankGrain : shade(palette.plank, tone));
            }
            plot(x, e + boardDepth - 1, palette.plankDark);
            if (x === knot) {
                plot(x, e + 3, palette.plankGrain);
                plot(x + 1, e + 3, palette.plankDark);
                plot(x, e + 4, palette.plankDark);
            }
        }
        // Two nails at each end.
        for (const x of [from + 2, to - 2]) {
            plot(x, edgeAt(x) + 2, palette.nail);
            plot(x, edgeAt(x) + boardDepth - 3, palette.nail);
        }
    };
    holes.forEach((hole, h) => {
        if (hole.kind === 'bowl') {
            // Three level boards stacked down the hole, each shifted a little;
            // the bottom one shorter. (Level, so no one-pixel step splits a
            // board in two.)
            for (let b = 0; b < 3; b += 1) {
                const y = -2 + b * (boardDepth + 1);
                const shift = Math.round((hash(h, b, 124) - 0.5) * 6);
                const from = hole.from - 3 - Math.floor(hash(h, b, 120) * 3) + shift;
                let to = hole.to + 3 + Math.floor(hash(h, b, 121) * 3) + shift;
                if (b === 2) {
                    to -= Math.round((to - from) * 0.28);
                }
                board(from, to, y, 0, h * 10 + b);
            }
            return;
        }
        // The crack: one board across the top...
        const topFrom = hole.from - 3 - Math.floor(hash(h, 0, 120) * 3);
        const topTo = hole.to + 3 + Math.floor(hash(h, 0, 121) * 3);
        board(topFrom, topTo, -2, 0, h * 10);
        // ...and one slanting across the split, its ends on stone either
        // side: high on the steep side, low on the long slope.
        const from = hole.from - 4;
        const to = hole.to + 4;
        const drop = 7 + Math.floor(hash(h, 1, 124) * 4);
        const steepLeft = hole.deepAt < 0.5;
        const high = 4;
        const slope = (steepLeft ? drop : -drop) / (to - from);
        board(from, to, steepLeft ? high : high + drop, slope, h * 10 + 1);
    });

    // ----- Ivy, wandering down from the top -----
    const vines = Math.max(2, Math.floor(W / 55));
    for (let i = 0; i < vines; i += 1) {
        let x = Math.floor(hash(i, 0, 80) * W);
        // Not out of a hole (it would hang across the opening).
        if (holes.some((hole) => x >= hole.from - 3 && x <= hole.to + 3)) {
            continue;
        }
        let y = top[Math.min(W - 1, Math.max(0, x))]!;
        const length = 6 + Math.floor(hash(i, 1, 80) * Math.max(4, H - y - 4));
        let drift = hash(i, 2, 80) < 0.5 ? -1 : 1;
        for (let step = 0; step < length && y < H; step += 1) {
            plot(x, y, palette.ivyStem);
            // A leaf every third step, alternating sides: a little cluster.
            if (step % 3 === 1) {
                const side = (step / 3) % 2 < 1 ? -1 : 1;
                const leaf = palette.ivyLeaf[1 + Math.floor(hash(i, step, 81) * 2)]!;
                plot(x + side, y, leaf);
                plot(x + side * 2, y, palette.ivyLeaf[0]!);
                plot(x + side, y - 1, palette.ivyLeaf[2]!);
                if (hash(i, step, 83) < 0.6) {
                    plot(x + side * 2, y + 1, palette.ivyLeaf[0]!);
                }
            }
            y += 1;
            // It wanders: drifting one way for a while, then the other.
            if (hash(i, step, 82) < 0.4) {
                x += drift;
            }
            if (hash(i, step, 84) < 0.15) {
                drift = -drift;
            }
            x = Math.max(0, Math.min(W - 1, x));
        }
    }
}