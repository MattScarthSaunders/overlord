/**
 * The app's own mouse cursors (only inside the window): a loose steel
 * gauntlet, palm down, slowly flexing its fingers; pressing the button snaps
 * it into a point with a jab towards it; and a quill over anything you type
 * into. Claim the golden gauntlet (level 20) and it's gilded. While dragging
 * out a text selection the normal text cursor comes back.
 *
 * The art is drawn here as pixel grids and turned into images at start-up,
 * two CSS pixels per art pixel (with a 2x image for sharp Retina edges). The
 * gauntlet is modelled from simple shapes, tilted up-left, lit from the top
 * left and given a solid side face, so it reads as a steel hand at an angle.
 */

import { watch } from 'vue';
import { hasUnlocked } from '../progress/level.js';

const palette: Record<string, string> = {
    o: '#08080b', // outline
    K: '#eef1f5', // glint on joints and edges
    h: '#b7bdc7', // lit steel
    s: '#69707b', // steel
    m: '#3b3f47', // steel in shade
    d: '#25272d', // plate seams
    D: '#1a1b20', // side faces
    w: '#f4efe2', // feather
    f: '#bdb5a1', // feather shade
    q: '#8a6b3d', // quill shaft
    k: '#2c2a33', // nib
    i: '#3b2a6b', // ink on the nib
    y: '#dfe6ee', // click spark
};

/** The golden gauntlet (a level 20 reward): the same plates, gilded. */
const goldPalette: Record<string, string> = {
    ...palette,
    K: '#fff4c4', // glint
    h: '#f2cf6b', // lit gold
    s: '#c48f2e', // gold
    m: '#7d5518', // gold in shade
    d: '#4d3310', // plate seams
    D: '#34220a', // side faces
    y: '#fff0a8', // click spark
};

type Point = [number, number];

function capsule(p: Point, a: Point, b: Point, r: number) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= r;
}

/** How the hand is held: each finger's curl (0 straight .. 1 fully curled). */
type Pose = {
    curls: [number, number, number, number];
    /** Thumb tucked in under the hand (pointing) or loosely out. */
    thumbIn: number;
    /** Shift along the pointing direction (the jab), in art pixels. */
    reach: number;
    /** Pinching: the index swung in (degrees, overriding its splay) to meet the thumb's tip here. */
    pinch?: { indexSplay: number; thumbTip: Point };
};

// Index, middle, ring, little: knuckle x, length, splay (degrees).
const fingers: Array<[number, number, number]> = [
    [-3, 10, -24],
    [-1, 11, -8],
    [1, 10, 7],
    [3, 8, 21],
];

/** A capsule that narrows from `r0` at `a` to `r1` at `b`: a clawed finger. */
function taper(p: Point, a: Point, b: Point, r0: number, r1: number) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= r0 + (r1 - r0) * t ? t : null;
}

/** A jointed finger: dark steel, a bright glint at each joint, a claw tip. */
function finger(p: Point, base: Point, angle: number, length: number, curl: number): string | null {
    const reach = length * (1 - curl * 0.72);
    const tip: Point = [base[0] + Math.sin(angle) * reach, base[1] - Math.cos(angle) * reach];
    const t = taper(p, base, tip, 0.95, 0.3);
    if (t === null) {
        return null;
    }
    if (curl > 0.35 && t > 1 - curl * 0.5) {
        return 'm';
    }
    return curl < 0.85 && [0.38, 0.7].some((at) => Math.abs(t - at) * reach < 0.5) ? 'K' : 's';
}

/**
 * The gauntlet, palm down, in its own frame: wrist at the origin, fingers
 * reaching up (-y), thumb on the left, the vambrace running down (+y).
 * Parts are listed front to back.
 */
function gauntletAt(point: Point, pose: Pose): { part: number; mat: string } | null {
    const p: Point = [point[0], point[1] + pose.reach];
    const [x, y] = p;
    const parts: Array<() => string | null> = [
        ...fingers.map(([kx, length, splay], i) => () => finger(
            p,
            [kx, -6.4],
            ((i === 0 && pose.pinch ? pose.pinch.indexSplay : splay) * Math.PI) / 180,
            length,
            pose.curls[i]!,
        )),
        // Back of the hand: a plate with a seam across the knuckles.
        () => (Math.abs(x) <= 3.5 - Math.max(0, y + 1) * 0.15 && y >= -6.9 && y <= 0.4
            ? (y > -5.4 && y < -4.7 ? 'd' : 's')
            : null),
        // Thumb: from under the side of the hand, out to the side or (when
        // pointing) tucked in along it.
        () => {
            const out = 1 - pose.thumbIn;
            const tip: Point = pose.pinch?.thumbTip ?? [-5.6 - out * 3.4, -2.6 - out * 1.4 - pose.thumbIn * 2.2];
            const t = taper(p, [-3.8, -0.8], tip, 1.1, 0.4);
            return t === null ? null : Math.abs(t - 0.55) < 0.12 ? 'K' : 's';
        },
        // Wrist: a narrower band.
        () => (Math.abs(x) <= 3 && y > 0.4 && y <= 1.4 ? 'd' : null),
        // Vambrace: long and flaring, a ridge down its spine, a lit rim.
        () => {
            if (y <= 1.4 || y > 8.6 || Math.abs(x) > 3.4 + (y - 1.4) * 0.36) {
                return null;
            }
            if (y > 7.7) {
                return 'h';
            }
            if (y > 7) {
                return 'd';
            }
            return Math.abs(x + 0.7) < 0.5 ? 'h' : 's';
        },
    ];
    for (let i = 0; i < parts.length; i++) {
        const mat = parts[i]!();
        if (mat) {
            return { part: i, mat };
        }
    }
    return null;
}

/** Pointing up and to the left. */
const tilt = (-34 * Math.PI) / 180;
/** Art pixels per unit of the model: higher means finer detail. */
const modelScale = 1.4;
/** Thickness: the side faces showing below and to the right. */
const sideOffsets: Point[] = [[0, 1], [1, 1], [1, 2]];
const span = 64;
const origin: Point = [34, 36];

function buildGauntlet(pose: Pose, angle = tilt) {
    // Rasterise: map each pixel centre back into the hand's frame.
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const front: Array<Array<{ part: number; mat: string } | null>> = [];
    for (let py = 0; py < span; py++) {
        front.push([]);
        for (let px = 0; px < span; px++) {
            const dx = (px + 0.5 - origin[0]) / modelScale;
            const dy = (py + 0.5 - origin[1]) / modelScale;
            front[py]!.push(gauntletAt([dx * cos - dy * sin, dx * sin + dy * cos], pose));
        }
    }
    const get = (x: number, y: number) => front[y]?.[x] ?? null;
    const out = Array.from({ length: span }, () => Array<string>(span).fill('.'));
    for (let y = 0; y < span; y++) {
        for (let x = 0; x < span; x++) {
            const cell = get(x, y);
            if (cell) {
                const same = (nx: number, ny: number) => get(nx, ny)?.part === cell.part;
                const behindSomething = [[1, 0], [-1, 0], [0, 1], [0, -1]]
                    .some(([ox, oy]) => { const n = get(x + ox!, y + oy!); return n !== null && n.part < cell.part; });
                if (behindSomething) {
                    out[y]![x] = 'o';
                } else if (cell.mat !== 's') {
                    out[y]![x] = cell.mat;
                } else if (!same(x + 1, y + 1) || !same(x + 1, y)) {
                    out[y]![x] = 'm';
                } else if (!same(x - 1, y - 1) || !same(x, y - 1)) {
                    out[y]![x] = 'h';
                } else {
                    out[y]![x] = cell.mat;
                }
                continue;
            }
            const source = sideOffsets.map(([ox, oy]) => get(x - ox, y - oy)).find(Boolean);
            if (source) {
                out[y]![x] = 'D';
            }
        }
    }
    // Outline everything solid.
    const solid = (x: number, y: number) => (out[y]?.[x] ?? '.') !== '.' && out[y]![x] !== 'o';
    const edges: Point[] = [];
    for (let y = 0; y < span; y++) {
        for (let x = 0; x < span; x++) {
            if (out[y]![x] === '.' && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) {
                edges.push([x, y]);
            }
        }
    }
    for (const [x, y] of edges) {
        out[y]![x] = 'o';
    }
    return out;
}

/** The fingertip: the topmost solid pixel (the index points furthest up). */
function fingertip(grid: string[][]): Point {
    for (let y = 0; y < grid.length; y++) {
        const x = grid[y]!.findIndex((c) => c !== '.' && c !== 'o');
        if (x >= 0) {
            return [x, y - 1];
        }
    }
    return [0, 0];
}

function crop(grids: string[][][], hot: Point) {
    let [x0, y0, x1, y1] = [span, span, 0, 0];
    for (const grid of grids) {
        grid.forEach((row, y) => row.forEach((c, x) => {
            if (c !== '.') {
                [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
            }
        }));
    }
    return {
        grids: grids.map((grid) => grid.slice(y0, y1 + 1).map((row) => row.slice(x0, x1 + 1).join(''))),
        hot: [hot[0] - x0, hot[1] - y0] as Point,
    };
}

/** A point in the hand's frame, as a pixel of a grid built at `angle`. */
function toPixel([x, y]: Point, angle: number): Point {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [
        Math.round((x * cos - y * sin) * modelScale + origin[0] - 0.5),
        Math.round((x * sin + y * cos) * modelScale + origin[1] - 0.5),
    ];
}

/**
 * Picking a goblin up by the scruff: the hand turned to point left (the
 * wrist off to the right of the goblin), the index curled in to meet the
 * thumb, the other fingers tucked away. Where they meet is the hotspot, so
 * the goblin's collar is held between them.
 */
const pinchTilt = (258 * Math.PI) / 180;
const pinchPose: Pose = {
    curls: [0.8, 0.95, 0.95, 0.95],
    thumbIn: 0,
    reach: 0,
    pinch: { indexSplay: -88, thumbTip: [-7.2, -5.4] },
};
/** Where index and thumb meet, in the hand's frame. */
const pinchPoint: Point = [-7.9, -6.0];

/** Frames of the loose hand slowly flexing, one full breath. */
const flexFrames = 16;
/** The jab: drawn back, thrust past the point, settled on it. */
const jab = [-2.5, 2, 0];

function gauntlets() {
    const idle = Array.from({ length: flexFrames }, (_, i) => {
        // Each finger a little out of step with the next, like a real hand.
        const curl = (lag: number) => 0.22 + 0.2 * (0.5 - 0.5 * Math.cos(((i / flexFrames) - lag) * Math.PI * 2));
        return buildGauntlet({ curls: [curl(0), curl(0.06), curl(0.12), curl(0.18)], thumbIn: 0, reach: 0 });
    });
    const point = jab.map((reach) => buildGauntlet({ curls: [0, 1, 1, 1], thumbIn: 1, reach }));
    const hot = fingertip(point[point.length - 1]!);
    // A little spark off the fingertip as it lands.
    const settled = point[point.length - 1]!;
    for (const [ox, oy] of [[-2, 1], [-3, 1], [-2, -1], [-3, -2], [0, -2], [0, -3], [2, -1], [3, -2]] as Point[]) {
        if (settled[hot[1] + oy]?.[hot[0] + ox] === '.') {
            settled[hot[1] + oy]![hot[0] + ox] = 'y';
        }
    }
    const pinch = buildGauntlet(pinchPose, pinchTilt);
    const pinchHot = toPixel(pinchPoint, pinchTilt);
    const { grids, hot: cropped } = crop([...idle, ...point], hot);
    const { grids: [pinchGrid], hot: pinchCropped } = crop([pinch], pinchHot);
    return {
        idle: grids.slice(0, flexFrames),
        point: grids.slice(flexFrames),
        hot: cropped,
        pinch: pinchGrid!,
        pinchHot: pinchCropped,
    };
}

const quill = [
    '............ooo',
    '..........oowwo',
    '.........owwwfo',
    '........owwwfo.',
    '.......owwwwfo.',
    '......owwwwfo..',
    '.....owwwwfo...',
    '....owwwfwfo...',
    '...owwfwqoo....',
    '...owfqoo......',
    '..oqqoo........',
    '..oqo..........',
    '.oko...........',
    '.oio...........',
    'oko............',
    'oo.............',
];

function render(grid: string[], scale: number, inks = palette): string {
    const canvas = document.createElement('canvas');
    canvas.width = grid[0]!.length * scale;
    canvas.height = grid.length * scale;
    const ctx = canvas.getContext('2d')!;
    grid.forEach((row, y) => {
        [...row].forEach((cell, x) => {
            const color = inks[cell];
            if (color) {
                ctx.fillStyle = color;
                ctx.fillRect(x * scale, y * scale, scale, scale);
            }
        });
    });
    return canvas.toDataURL('image/png');
}

/**
 * A cursor value; the hotspot is given in art pixels. `size` is CSS pixels
 * per art pixel: Retina screens get exactly 2 x size device pixels each, and
 * other screens a whole-pixel 1x image as near that size as possible.
 */
function cursorValue(grid: string[], hotX: number, hotY: number, fallback: string, size = 2, inks = palette): string {
    const oneScale = Math.max(1, Math.round(size));
    const one = render(grid, oneScale, inks);
    const two = render(grid, size * 2, inks);
    const sharp = `-webkit-image-set(url("${two}") 2x) ${Math.round(hotX * size)} ${Math.round(hotY * size)}, ${fallback}`;
    return CSS.supports('cursor', sharp) ? sharp : `url("${one}") ${hotX * oneScale} ${hotY * oneScale}, ${fallback}`;
}

/** The gauntlet's finer art: 1.5 CSS pixels (3 on Retina) per art pixel. */
const gauntletSize = 1.5;



/** How long one slow flex of the loose hand takes. */
const flexPeriod = 5200;
/** When each jab frame shows after pressing, in ms. */
const jabTimes = [0, 55, 130];

/** The resting gauntlet as an image (for the reward's preview). */
export function gauntletPicture(gold: boolean, scale: number): string {
    return render(gauntlets().idle[0]!, scale, gold ? goldPalette : palette);
}

/** Set up the cursor images, animate them, and track pressing / selecting. */
export function installCursors() {
    const root = document.documentElement;
    const { idle, point, hot, pinch, pinchHot } = gauntlets();
    // Steel, or gold once the golden gauntlet is claimed (and switched on).
    const framesIn = (inks: Record<string, string>) => ({
        idle: idle.map((grid) => cursorValue(grid, ...hot, 'pointer', gauntletSize, inks)),
        point: point.map((grid) => cursorValue(grid, ...hot, 'pointer', gauntletSize, inks)),
        pinch: cursorValue(pinch, ...pinchHot, 'grabbing', gauntletSize, inks),
    });
    const steel = framesIn(palette);
    let gold: ReturnType<typeof framesIn> | null = null;
    let idleValues = steel.idle;
    let pointValues = steel.point;
    root.style.setProperty('--cursor-pinch', steel.pinch);
    root.style.setProperty('--cursor-quill', cursorValue(quill, 0, 15, 'text'));
    root.style.setProperty('--cursor-press', pointValues[pointValues.length - 1]!);
    let frame = -1;
    watch(() => hasUnlocked('goldGauntlet'), (gilded) => {
        if (gilded) {
            gold ??= framesIn(goldPalette);
        }
        const set = gilded && gold ? gold : steel;
        ({ idle: idleValues, point: pointValues } = set);
        root.style.setProperty('--cursor-pinch', set.pinch);
        root.style.setProperty('--cursor-point', idleValues[Math.max(0, frame)]!);
        root.style.setProperty('--cursor-press', pointValues[pointValues.length - 1]!);
    });

    // The loose hand flexes slowly, only while the mouse is over the window.
    let flexTimer: number | null = null;
    const showFlex = () => {
        const next = Math.floor(((performance.now() % flexPeriod) / flexPeriod) * flexFrames);
        if (next !== frame) {
            frame = next;
            root.style.setProperty('--cursor-point', idleValues[frame]!);
        }
    };
    const startFlex = () => {
        if (flexTimer === null) {
            showFlex();
            flexTimer = window.setInterval(showFlex, flexPeriod / flexFrames);
        }
    };
    const stopFlex = () => {
        if (flexTimer !== null) {
            window.clearInterval(flexTimer);
            flexTimer = null;
        }
    };
    root.style.setProperty('--cursor-point', idleValues[0]!);
    document.addEventListener('mouseenter', startFlex);
    document.addEventListener('mouseleave', stopFlex);
    window.addEventListener('blur', stopFlex);
    window.addEventListener('mousemove', startFlex, { once: true });

    // Pressing: snap into a point and jab towards it.
    let pressing = false;
    let jabTimers: number[] = [];
    const release = () => {
        pressing = false;
        jabTimers.forEach((t) => window.clearTimeout(t));
        jabTimers = [];
        root.classList.remove('cursor-pressing', 'cursor-selecting');
    };
    window.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) {
            return;
        }
        pressing = true;
        jabTimers.forEach((t) => window.clearTimeout(t));
        jabTimers = jabTimes.map((at, i) => window.setTimeout(() => {
            root.style.setProperty('--cursor-press', pointValues[i]!);
        }, at));
        root.style.setProperty('--cursor-press', pointValues[0]!);
        root.classList.add('cursor-pressing');
    }, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', release);
    document.addEventListener('selectionchange', () => {
        if (pressing && hasSelection()) {
            root.classList.add('cursor-selecting');
        }
    });
}

function hasSelection(): boolean {
    const field = document.activeElement;
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        try {
            if (field.selectionStart !== null && field.selectionStart !== field.selectionEnd) {
                return true;
            }
        } catch {
            // Input types without a text selection.
        }
    }
    const selection = window.getSelection();
    return Boolean(selection && !selection.isCollapsed && selection.toString().length);
}
