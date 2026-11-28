<template>
    <canvas
        ref="canvasEl"
        class="overlord-goblin"
        :style="{ width: `${art.width * scale}px`, height: `${art.height * scale}px` }"
        aria-hidden="true"
    />
</template>

<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { claimed, currentLevel, disabled, hasUnlocked } from '../../progress/level.js';
import {
    overlordArt as art,
    goldRopeColors,
    overlordItems,
    ropeColors,
    swayKey,
    type OverlordDress,
    type OverlordItem,
    type SwayState,
} from './overlordArt.js';

/**
 * The overlord: a chubby, friendly little goblin in a torn brown tunic,
 * sitting on a rope swing, holding on to the ropes. His finery comes with
 * XP levels (electron/progress/Unlocks.ts): a cushion for the seat, a scarf, a
 * pet bat on the rope, a cape, golden ropes, a crown and a
 * sceptre. As a `statue` he's carved in stone, ropes cut. Shaded pixel art at a much finer grain than
 * the scouts in the forest. While `talking` his mouth chatters and his head
 * bobs; otherwise he blinks (happy closed eyes) now and then. While
 * `working` he lets go of the ropes and writes in a big book on his lap,
 * stops to ponder with the quill to his lips, has an idea (a light bulb) and
 * gets back to writing.
 */
const props = withDefaults(defineProps<{
    talking?: boolean;
    working?: boolean;
    scale?: number;
    /** Dress him in exactly these (a reward's preview), instead of what's been unlocked. */
    dress?: OverlordDress | null;
    /** Hold still: drawn once, no blinking or kicking. */
    still?: boolean;
    /** Carved in stone (the camp's statue): grey, still, the ropes cut off above his hands. */
    statue?: boolean;
}>(), {
    talking: false,
    working: false,
    scale: 3,
    dress: null,
    still: false,
    statue: false,
});

const canvasEl = ref<HTMLCanvasElement | null>(null);

const c = {
    outline: '#1d2e19',
    // Cel shading like the sticker: shade, base, highlight. The base is the
    // small goblins' skin (scripts/build-goblin-sheet.py), so they match.
    skin: ['#356a2a', '#4a943a', '#64b752'],
    earInner: ['#d45f88', '#ec7fa4', '#f6a6c2'],
    eye: '#1d1d1d',
    shine: '#ffffff',
    white: ['#d6dade', '#ffffff'],
    mouth: '#5a1a22',
    tongue: '#e8798a',
    fang: '#ffffff',
    wood: ['#5b3a1e', '#7a5030', '#9a6a40', '#b88654'],
    cushion: ['#3a1c60', '#5a2d91', '#7b48b8', '#9a6ad0'],
    gold: ['#9c6b22', '#d9a441', '#f2cf6b'],
    ruby: ['#a3243c', '#f07a8a'],
    sapphire: ['#2f4fae', '#8ab0f0'],
    pearl: ['#d8cdb4', '#fff6e0'],
    leather: ['#5e1f1a', '#8a3024', '#a8452f'],
    page: ['#d9c8a0', '#f4ead2', '#fffaf0'],
    ink: '#6b5a44',
    feather: ['#cfc8b8', '#f2eee4', '#ffffff'],
    shaft: '#5b3a1e',
    nib: '#2b2b2b',
    bulb: ['#e0b23a', '#ffe27a', '#fffbe0'],
    bulbBase: ['#6d717a', '#a4a9b2'],
    ray: '#ffe27a',
    velvet: ['#6e1222', '#9e1c30', '#c43349'],
    ermine: ['#d9d3c6', '#f6f3ec', '#ffffff'],
    spot: '#1d1d1d',
    scarf: ['#1d3a73', '#2d5aa8', '#4b7fcc'],
    tunic: ['#4f331d', '#74502f', '#946c44'],
    batWing: '#8a68b0',
    batFur: '#55407a',
    batEye: '#f2cf6b',
};

// His cloak: far too big, hanging from his shoulders down behind him and the
// whole swing, hemmed in ermine.
const cloakTop = 41;
const cloakHem = 89;
const cloakShape = polygon([
    [29, cloakTop], [51, cloakTop], [57, 45], [59.5, 55], [60.5, 70], [62, cloakHem], [18, cloakHem],
    [19.5, 70], [20.5, 55], [23, 45],
]);

// The swing he rides (if any) shares its angle; the cloak trails behind the
// motion, most at the hem.
const sway = inject<SwayState>(swayKey, { angle: 0 });
let lastAngle = 0;
let lastSwayAt = 0;
let cloakLag = 0;

function updateCloakLag(now: number) {
    const dt = lastSwayAt ? Math.max(1, now - lastSwayAt) : 70;
    const velocity = ((sway.angle - lastAngle) / dt) * 1000; // degrees per second
    lastAngle = sway.angle;
    lastSwayAt = now;
    const target = Math.max(-3, Math.min(3, -velocity * 1.6));
    cloakLag += (target - cloakLag) * Math.min(1, dt / 250);
}

/** The cloak, sheared sideways by the lag (fixed at the shoulders). */
const cloak = bounded((x: number, y: number): boolean => {
    const down = Math.max(0, (y + 0.5 - cloakTop) / (cloakHem - cloakTop));
    return cloakShape(x - cloakLag * down ** 1.6, y);
}, [18 - 4, cloakTop, 62 + 4, cloakHem]);
// Where it drapes over his shoulders and the tops of his arms.
const drapes = union(ellipse(30.5, 45, 6, 3.4), ellipse(49.5, 45, 6, 3.4));

function ermine(x: number, y: number): string {
    return (x * 3 + y * 5) % 11 === 0 ? c.spot : (x + y) % 5 === 0 ? c.ermine[0]! : c.ermine[1]!;
}

/** A bare stump arm from the shoulder to the hand. */
function arm(sx: number, sy: number, hx: number, hy: number) {
    part(capsule(sx, sy, hx, hy, 2.6), cel((sx + hx) / 2, (sy + hy) / 2 - 1, 5, 3, c.skin));
}

/** Ragged hem of his tunic: torn into uneven points. */
const tears = [0, 1, 2, 1, 0, 1, 0, 2, 1, 0, 1, 2, 0, 0, 2, 1, 0, 1, 0, 2, 1, 0, 2, 1];
function tunicHem(x: number): number {
    return 59 + tears[((x % tears.length) + tears.length) % tears.length]!;
}
// Below his tummy the tunic hangs on over his lap.
const tunicSkirt = polygon([[29, 50], [51, 50], [52.5, 63], [27.5, 63]]);

/** One stage of his working loop, with progress `t` (0–1) through it. */
type Work = { phase: 'write' | 'think' | 'idea'; t: number; now: number };

const workPhases: Array<[Work['phase'], number]> = [['write', 2800], ['think', 2000], ['idea', 1100]];
const workCycle = workPhases.reduce((sum, [, ms]) => sum + ms, 0);
let workStart = 0;

function workAt(now: number): Work {
    let into = (now - workStart) % workCycle;
    for (const [phase, ms] of workPhases) {
        if (into < ms) {
            return { phase, t: into / ms, now };
        }
        into -= ms;
    }
    return { phase: 'write', t: 0, now };
}

/**
 * His crown, far too big for him: drawn in its own frame (u along the band,
 * v up from its bottom rim) and tipped down to the left, so it has slid over
 * his left ear and the brim sits low over his left eye.
 */
const crown = {
    cx: 40,
    cy: 21,
    tilt: (-17 * Math.PI) / 180,
    halfWidth: 22,
    band: 7,
    spikes: [-17.5, -8.75, 0, 8.75, 17.5],
    spikeHalf: 4.4,
    spikeHeight: (u: number) => (u === 0 ? 10 : 8),
};

function crownFrame(x: number, y: number): [number, number] {
    const dx = x + 0.5 - crown.cx;
    const dy = y + 0.5 - crown.cy;
    const cos = Math.cos(crown.tilt);
    const sin = Math.sin(crown.tilt);
    // Undo the tilt; v grows upwards from the bottom of the band.
    return [dx * cos + dy * sin, -(-dx * sin + dy * cos)];
}

/** Back from the crown's frame to art pixels (the inverse of crownFrame). */
function fromCrownFrame(u: number, v: number): [number, number] {
    const cos = Math.cos(crown.tilt);
    const sin = Math.sin(crown.tilt);
    return [crown.cx + u * cos + v * sin - 0.5, crown.cy + u * sin - v * cos - 0.5];
}

/** A box around a region of the crown's frame. */
function crownBounds(u0: number, v0: number, u1: number, v1: number): Bounds {
    const corners = [fromCrownFrame(u0, v0), fromCrownFrame(u1, v0), fromCrownFrame(u0, v1), fromCrownFrame(u1, v1)];
    return [
        Math.min(...corners.map(([x]) => x)), Math.min(...corners.map(([, y]) => y)),
        Math.max(...corners.map(([x]) => x)), Math.max(...corners.map(([, y]) => y)),
    ];
}

function nearestSpike(u: number): number {
    return crown.spikes.reduce((best, c) => (Math.abs(u - c) < Math.abs(u - best) ? c : best));
}

/**
 * Whether an art pixel is inside a shape. `bounds` ([x0, y0, x1, y1], art
 * pixels) is an optional box the shape fits in, so drawing only scans there.
 */
type Shape = ((x: number, y: number) => boolean) & { bounds?: Bounds };
type Bounds = [number, number, number, number];

function bounded(shape: (x: number, y: number) => boolean, bounds: Bounds): Shape {
    return Object.assign(shape, { bounds });
}
type Shade = (x: number, y: number) => string;

let pixels: string[][] = [];
let frameTimer: number | null = null;
let blinkUntil = 0;
let nextBlink = performance.now() + 2500;
// Now and then he kicks his legs like a toddler: each leg swings up twice,
// the two taking turns.
const kickDuration = 1100;
let kickStart = -Infinity;
let nextKick = performance.now() + 3000 + Math.random() * 3000;

/** How far each foot is lifted (0–1) at `now`. */
function kickLift(now: number): [number, number] {
    const t = (now - kickStart) / kickDuration;
    if (t < 0 || t >= 1) {
        return [0, 0];
    }
    const wave = Math.sin(t * Math.PI * 4);
    return [Math.max(0, wave), Math.max(0, -wave)];
}

function ellipse(cx: number, cy: number, rx: number, ry: number): Shape {
    return bounded(
        (x, y) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1,
        [cx - rx, cy - ry, cx + rx, cy + ry],
    );
}

function union(...shapes: Shape[]): Shape {
    const fn = (x: number, y: number) => shapes.some((shape) => shape(x, y));
    if (!shapes.every((shape) => shape.bounds)) {
        return fn;
    }
    const all = shapes.map((shape) => shape.bounds!);
    return bounded(fn, [
        Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])),
        Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3])),
    ]);
}

function polygon(points: Array<[number, number]>): Shape {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return bounded((x, y) => {
        const px = x + 0.5;
        const py = y + 0.5;
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
            const [xi, yi] = points[i]!;
            const [xj, yj] = points[j]!;
            if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
                inside = !inside;
            }
        }
        return inside;
    }, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
}

/** A rounded stroke from (x1, y1) to (x2, y2): arms. */
function capsule(x1: number, y1: number, x2: number, y2: number, r: number): Shape {
    return bounded((x, y) => {
        const px = x + 0.5;
        const py = y + 0.5;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
        return (px - (x1 + t * dx)) ** 2 + (py - (y1 + t * dy)) ** 2 <= r * r;
    }, [Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r]);
}

/** Flat cel shading: a shadow crescent low on the right, a small highlight. */
function cel(cx: number, cy: number, rx: number, ry: number, ramp: string[]): Shade {
    return (x, y) => {
        const t = -0.5 * ((x + 0.5 - cx) / rx) - 0.8 * ((y + 0.5 - cy) / ry);
        return t < -0.42 ? ramp[0]! : t > 0.78 ? ramp[2]! : ramp[1]!;
    };
}

/** Round-body shading lit from the top left, in up to four bands. */
function lit(cx: number, cy: number, rx: number, ry: number, ramp: string[]): Shade {
    return (x, y) => {
        const t = -0.55 * ((x + 0.5 - cx) / rx) - 0.75 * ((y + 0.5 - cy) / ry);
        const band = t > 0.5 ? 3 : t > 0.05 ? 2 : t > -0.45 ? 1 : 0;
        return ramp[Math.min(band, ramp.length - 1)]!;
    };
}

function flat(color: string): Shade {
    return () => color;
}

function plot(x: number, y: number, color: string) {
    if (x >= 0 && y >= 0 && x < art.width && y < art.height) {
        pixels[y]![x] = color;
    }
}

/** Fill a shape with a 1px outline around it (drawn over what's behind). */
function part(shape: Shape, shade: Shade, outline = true, dy = 0) {
    // Only scan the shape's box (plus a pixel for its outline).
    const [bx0, by0, bx1, by1] = shape.bounds ?? [0, 0, art.width, art.height];
    const x0 = Math.max(0, Math.floor(bx0) - 2);
    const x1 = Math.min(art.width - 1, Math.ceil(bx1) + 2);
    const y0 = Math.max(0, Math.floor(by0 + dy) - 2);
    const y1 = Math.min(art.height - 1, Math.ceil(by1 + dy) + 2);
    for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
            if (shape(x, y - dy)) {
                plot(x, y, shade(x, y - dy));
            } else if (outline && (shape(x - 1, y - dy) || shape(x + 1, y - dy)
                || shape(x, y - dy - 1) || shape(x, y - dy + 1))) {
                plot(x, y, c.outline);
            }
        }
    }
}

function line(x0: number, y0: number, x1: number, y1: number, color: string) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i += 1) {
        plot(Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps), color);
    }
}

/** A quill from its nib to its feather tip; the vane covers the upper part. */
function quill(nx: number, ny: number, tx: number, ty: number, dy = 0) {
    line(nx, ny + dy, tx, ty + dy, c.shaft);
    plot(Math.round(nx), Math.round(ny + dy), c.nib);
    const vx = nx + (tx - nx) * 0.45;
    const vy = ny + (ty - ny) * 0.45;
    part(capsule(vx, vy, tx, ty, 1.5), cel((vx + tx) / 2, (vy + ty) / 2, 2, 3, c.feather), true, dy);
    line(vx, vy + dy, tx, ty + dy, c.feather[0]!);
}

// The open book on his lap (left page, then the right one mirrored).
const leftPage: Array<[number, number]> = [[23, 46.5], [39.5, 49], [39.5, 58.5], [23, 56]];
const rightPage = leftPage.map(([x, y]) => [80 - x, y] as [number, number]);
const bookCover = polygon([[21.5, 48], [40, 51], [58.5, 48], [58.5, 58], [40, 61], [21.5, 58]]);
const book = union(bookCover, polygon(leftPage), polygon(rightPage));
const lineLength = 12;
const lineCount = 4;

/** Where line `k`, letter `i` of the writing sits on a page (they follow the page's slant). */
function letterOn(side: 'left' | 'right', k: number, i: number): [number, number] {
    const slope = 2.5 / 16.5;
    if (side === 'left') {
        const x = 25 + i;
        return [x, Math.round(49.5 + 2 * k - (39.5 - x) * slope)];
    }
    const x = 42 + i;
    return [x, Math.round(49.5 + 2 * k - (x - 40.5) * slope)];
}

/** Gaps between words, the same every time. */
function isGap(k: number, i: number) {
    return (i * 7 + k * 3) % 5 === 0;
}

/** Draw the book and the writing so far; returns where the nib is. */
function drawBook(written: number): [number, number] {
    part(bookCover, cel(40, 54, 18, 6, c.leather));
    const pageShade = (spineSide: number): Shade => (x, y) => {
        const fromSpine = Math.abs(x + 0.5 - 40);
        return fromSpine < 1.6 ? c.page[0]! : (x + y + spineSide) % 17 === 0 ? c.page[0]! : fromSpine > 13 ? c.page[2]! : c.page[1]!;
    };
    part(polygon(leftPage), pageShade(0));
    part(polygon(rightPage), pageShade(5));
    for (let k = 0; k < lineCount; k += 1) {
        for (let i = 0; i < lineLength - (k === lineCount - 1 ? 4 : 0); i += 1) {
            if (!isGap(k, i)) {
                const [x, y] = letterOn('left', k, i);
                plot(x, y, c.ink);
            }
        }
    }
    let nib = letterOn('right', 0, 0);
    for (let n = 0; n < written; n += 1) {
        const k = Math.floor(n / lineLength);
        const i = n % lineLength;
        nib = letterOn('right', k, i);
        if (!isGap(k, i)) {
            plot(nib[0], nib[1], c.ink);
        }
    }
    return nib;
}

/** A light bulb popping on beside his head (to the upper right). */
function drawBulb(t: number, now: number) {
    const grow = Math.min(1, 0.45 + t * 5);
    const glass = ellipse(70.5, 5.2, 3.6 * grow, 4.1 * grow);
    part(glass, cel(70, 4.6, 3.6, 4.1, c.bulb));
    plot(69, 3, c.bulb[2]!);
    plot(69, 4, c.bulb[2]!);
    // A screw base with grey bands.
    part(polygon([[68.5, 9], [72.5, 9], [72.5, 12], [68.5, 12]]), (x, y) => (y % 2 === 0 ? c.bulbBase[1]! : c.bulbBase[0]!));
    if (grow < 1 || Math.floor(now / 140) % 3 === 0) {
        return;
    }
    // Rays.
    for (const [x0, y0, x1, y1] of [
        [62, 5, 64, 5], [77, 5, 79, 5],
        [63, 0, 65, 2], [78, 0, 76, 2],
        [64, 9, 65, 8], [77, 9, 76, 8],
    ] as const) {
        line(x0, y0, x1, y1, c.ray);
    }
}

/** This frame's rope: plain, or golden once he has the golden ropes. */
let ropeInk = ropeColors;

/** A twisted rope from the top of the art down to `bottom`. */
function rope(left: number, bottom: number, top = 0) {
    for (let y = top; y <= bottom; y += 1) {
        plot(left, y, ropeInk.outline);
        plot(left + 1, y, y % 3 === 2 ? ropeInk.dark : ropeInk.light);
        plot(left + 2, y, y % 3 === 0 ? ropeInk.dark : ropeInk.light);
        plot(left + 3, y, ropeInk.outline);
    }
}

/** Little pixel pictures: one palette colour per letter, '.' left alone. */
function sprite(rows: string[], x: number, y: number, inks: Record<string, string>) {
    rows.forEach((row, dy) => {
        [...row].forEach((cell, dx) => {
            const ink = inks[cell];
            if (ink) {
                plot(x + dx, y + dy, ink);
            }
        });
    });
}

// His bat, hanging upside down by its feet: wings folded, or flapping open.
const batFolded = [
    '.....o.o.....',
    '.....oBo.....',
    '....oBBBo....',
    '...oBBBBBo...',
    '..oBBBbBBBo..',
    '.oBBBbbbBBBo.',
    '.oBBBbbbBBBo.',
    '.oBBBbbbBBBo.',
    '..oBBbbbBBo..',
    '...oobbboo...',
    '...obYbYbo...',
    '...obbfbbo...',
    '...obo.obo...',
    '....o...o....',
];
const batOpen = [
    '.........o.o.........',
    '.........oBo.........',
    'ooo.....oBBBo.....ooo',
    'oBBoo..oBBBBBo..ooBBo',
    'oBBBBooBBBbBBBooBBBBo',
    '.oBBBBBBBbbbBBBBBBBo.',
    '.oBBBBBBBbbbBBBBBBBo.',
    '..oBBoBBBbbbBBBoBBo..',
    '..oBo.oBBbbbBBo.oBo..',
    '...o...oobbboo...o...',
    '.......obYbYbo.......',
    '.......obbfbbo.......',
    '.......obo.obo.......',
    '........o...o........',
];
const batInks = (c2: typeof c) => ({ o: c2.outline, B: c2.batWing, b: c2.batFur, Y: c2.batEye, f: c2.fang });

/** The sceptre from the hand (hx, hy) out to the orb at (tx, ty). */
function sceptre(hx: number, hy: number, tx: number, ty: number, h = 0) {
    const len = Math.hypot(tx - hx, ty - hy);
    const ux = (tx - hx) / len;
    const uy = (ty - hy) / len;
    // A short stub below the hand, the shaft up to the orb.
    part(capsule(hx - ux * 4, hy - uy * 4, tx - ux * 2, ty - uy * 2, 1), (x, y) => ((x + y) % 4 === 0 ? c.gold[2]! : c.gold[1]!), true, h);
    part(ellipse(tx + 0.5, ty + 0.5, 2.6, 2.6), cel(tx, ty, 2.6, 2.6, [c.ruby[0]!, c.ruby[0]!, c.ruby[1]!]), true, h);
    plot(Math.round(tx - 1), Math.round(ty - 1) + h, c.shine);
    // A little gold cross on top.
    const cx = Math.round(tx + ux * 3.5);
    const cy = Math.round(ty + uy * 3.5);
    for (const [dx, dy] of [[0, 0], [0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
        plot(cx + dx, cy + dy + h, c.gold[2]!);
    }
}

/** A tassel hanging from a rope's knot. */
function tassel(x: number, top: number) {
    part(polygon([[x - 1, top], [x + 2, top], [x + 3, top + 6], [x - 2, top + 6]]), (px, py) => (
        py < top + 1.5 ? c.velvet[1]! : px % 2 === 0 ? c.gold[1]! : c.gold[2]!
    ));
}

// Stone for the statue: every colour by how light it is.
const stone = ['#3f403c', '#5c5d57', '#7b7c74', '#9b9b91', '#bdbcb0'];
function toStone(color: string): string {
    const n = parseInt(color.slice(1), 16);
    const lum = (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
    return color === c.outline ? '#262622' : stone[Math.min(stone.length - 1, Math.floor(lum * stone.length * 1.1))]!;
}

function draw(mouth: number, blinking: boolean, bob: number, kick: [number, number] = [0, 0], work: Work | null = null) {
    pixels = Array.from({ length: art.height }, () => Array<string>(art.width).fill(''));
    const h = bob; // head offset while talking
    const [leftRope, rightRope] = art.ropes;
    const dress = props.dress;
    const wearing = Object.fromEntries(overlordItems.map((item) => [
        item, dress ? Boolean(dress[item]) : hasUnlocked(item),
    ])) as Record<OverlordItem, boolean>;
    ropeInk = wearing.ropes ? goldRopeColors : ropeColors;
    // A statue's ropes are cut off just above his hands.
    const ropeTop = props.statue ? 38 : 0;
    const talking = mouth > 0;
    // Talking, he points with his sceptre (his right hand off the rope).
    const pointing = wearing.sceptre && talking && !work;

    // The cloak hangs behind everything: him, the ropes and the seat.
    if (wearing.cape) {
        part(cloak, (x, y) => {
            if (!cloak(x, y + 2)) {
                return ermine(x, y);
            }
            // Long vertical folds that spread a little towards the hem.
            const down = Math.max(0, (y + 0.5 - cloakTop) / (cloakHem - cloakTop));
            const spread = (x - cloakLag * down ** 1.6 - 40) * (1 - (y - cloakTop) / 120);
            const band = ((Math.round(spread) % 7) + 7) % 7;
            return band === 0 ? c.velvet[0]! : band === 1 ? c.velvet[2]! : c.velvet[1]!;
        });
    }

    // The swing: a plank seat hung from two ropes, knotted underneath.
    part(polygon([[12, 61], [68, 61], [68, 65], [12, 65]]), (x, y) => (y === 61 ? c.wood[3]! : y === 64 ? c.wood[1]! : c.wood[2]!));
    for (const [x, y] of [[20, 63], [21, 63], [22, 63], [45, 62], [46, 62], [58, 63], [59, 63]] as const) {
        plot(x, y, c.wood[1]!); // grain
    }
    rope(leftRope, 66, ropeTop);
    rope(rightRope, 66, ropeTop);
    for (const ropeX of [leftRope, rightRope]) {
        part(ellipse(ropeX + 2, 67.5, 2.6, 1.8), lit(ropeX + 1.5, 67, 2.6, 1.8, [ropeInk.dark, ropeInk.dark, ropeInk.light, ropeInk.light]));
        if (wearing.ropes) {
            tassel(ropeX + 1.5, 69);
        }
    }

    // A plump purple cushion with gold tassels.
    if (wearing.cushion) {
        const cushion = union(
            ellipse(24.5, 58, 4.5, 4),
            ellipse(55.5, 58, 4.5, 4),
            polygon([[24, 54], [56, 54], [56, 62], [24, 62]]),
        );
        part(cushion, cel(36, 57, 20, 5, [c.cushion[0]!, c.cushion[1]!, c.cushion[3]!]));
        for (const tx of [22, 57]) {
            plot(tx, 61, c.gold[2]!);
            plot(tx, 62, c.gold[1]!);
            plot(tx + 1, 62, c.gold[0]!);
        }
    }

    // His body, covered by a torn brown tunic that hangs down over his lap.
    const torso = union(ellipse(40, 51.5, 11.5, 8.5), ellipse(40, 46.5, 8.5, 6));
    const tunic = bounded((x, y) => (torso(x, y) || tunicSkirt(x, y)) && y < tunicHem(x), [27, 40, 53, 63]);
    const cloth = cel(40, 50, 12, 12, c.tunic);
    part(tunic, cloth);
    // A patch, and a couple of darker creases.
    for (const [x, y] of [[43, 49], [44, 49], [45, 49], [43, 50], [44, 50], [45, 50]] as const) {
        plot(x, y, c.tunic[2]!);
    }
    for (const [x, y] of [[44, 48], [42, 50], [46, 50], [44, 51], [36, 56], [37, 57], [36, 58]] as const) {
        plot(x, y, c.tunic[0]!);
    }
    // His bare legs dangle from under the hem.
    for (const [hipX, out, lift] of [[32, -1, kick[0]], [48, 1, kick[1]]] as const) {
        part(
            capsule(hipX, 60, hipX + out * (0.5 + lift * 1.5), 63.5 - lift * 3.5, 2.8),
            cel(hipX, 62 - lift * 2, 3, 3, c.skin),
        );
    }

    // The end of his scarf hangs down his front, fringed.
    if (wearing.scarf) {
        part(polygon([[45, 42], [51.5, 42], [53, 56], [46.5, 57]]), (x, y) => (
            (y + 1) % 5 === 0 ? c.gold[1]! : x % 3 === 0 ? c.scarf[0]! : c.scarf[1]!
        ));
        for (let x = 46; x <= 53; x += 2) {
            plot(x, 57.5 - (x > 49 ? 1 : 0) | 0, c.scarf[1]!);
            plot(x, 58.5 - (x > 49 ? 1 : 0) | 0, c.scarf[0]!);
        }
    }

    // Working: the book on his lap, one hand steadying it, the other writing
    // (or, while pondering, holding the quill up to his lips; drawn later).
    if (work) {
        const written = work.phase === 'write' ? Math.floor(work.t * (lineCount * lineLength)) : lineCount * lineLength;
        const [nx, ny] = drawBook(written);
        arm(31, 45.5, 25.5, 51);
        if (work.phase === 'write') {
            // Little scribbling strokes as he goes; his hand rests on the page
            // just right of the nib.
            const wiggle = Math.floor(work.now / 90) % 2;
            const nibX = nx + 0.5;
            const nibY = ny + 0.5 - wiggle;
            quill(nibX, nibY, nibX + 7, nibY - 10);
            arm(50, 45.5, nibX + 3.4, nibY + 0.6);
        }
    } else {
        // Holding the ropes: the ropes pass in front of his hands, and his
        // fingers curl round them.
        arm(30, 47, leftRope - 0.5, 45);
        if (!pointing) {
            arm(50, 47, rightRope + 4.5, 45);
        }
        for (const ropeX of pointing ? [leftRope] : [leftRope, rightRope]) {
            rope(ropeX, 50, 40);
            for (const x of [ropeX + 1, ropeX + 2]) {
                plot(x, 44, c.outline);
                plot(x, 45, c.skin[1]!);
                plot(x, 46, c.skin[0]!);
                plot(x, 47, c.outline);
            }
        }
    }

    // The cloak drapes over his shoulders and the tops of his arms.
    if (wearing.cape) {
        part(drapes, (x, y) => (y < 43 ? c.velvet[2]! : !drapes(x, y + 1) ? c.velvet[0]! : c.velvet[1]!));
    }

    // His left ear is squashed flat under the crown, drooping out and down.
    const flatEar: Array<[number, number]> = [
        [23, 21], [17, 22], [11, 23.5], [4.5, 26.5], [6.5, 29.5], [9.5, 32],
        [13.5, 34], [18, 35.5], [23, 36],
    ];
    const flatEarInner: Array<[number, number]> = [
        [21, 24.5], [16, 25], [11.5, 26.5], [8.5, 28], [10.5, 30.5], [14, 32.5], [21, 33.5],
    ];

    // Ears shaped like acorns on their sides: a fairly straight top edge, a
    // round belly underneath, narrowing to a point that tips up and out.
    const leftEar: Array<[number, number]> = [
        [24, 16], [18, 14], [12, 12.5], [4, 10.5], [5.5, 14], [7, 18.5], [9.5, 23.5],
        [12.5, 27.5], [16.5, 30.5], [20.5, 32], [23.5, 32.5],
    ];
    const leftEarInner: Array<[number, number]> = [
        [22, 19], [17, 17], [12, 15.5], [8, 14.5], [9.5, 18.5], [12, 23], [15.5, 26.5], [21, 29.5],
    ];
    const mirror = (points: Array<[number, number]>) => points.map(([x, y]) => [art.width - x, y] as [number, number]);
    if (wearing.crown) {
        part(polygon(flatEar), cel(14, 28, 10, 7, c.skin), true, h);
        part(polygon(flatEarInner), cel(15, 29, 7, 5, c.earInner), false, h);
    } else {
        // No crown to squash it: both ears stand up.
        part(polygon(leftEar), cel(14, 22, 10, 10, c.skin), true, h);
        part(polygon(leftEarInner), cel(15, 22, 7, 7, c.earInner), false, h);
    }
    part(polygon(mirror(leftEar)), cel(66, 22, 10, 10, c.skin), true, h);
    part(polygon(mirror(leftEarInner)), cel(65, 22, 7, 7, c.earInner), false, h);

    // A big round head, a little wider at the cheeks.
    const head = union(ellipse(40, 25, 20, 16.5), ellipse(40, 31, 21, 11));
    part(head, cel(40, 26, 21, 17, c.skin), true, h);

    // Eyes: big round googly whites, the pupils wandering about with not a
    // thought behind them (the one under the crown droops down and out, the
    // other gazes up and away; with no crown, both gaze up, away from each
    // other). Writing, both look down at the page. Blinking closes them into
    // happy arches.
    const eyeShape = [
        '..######..',
        '.########.',
        '##########',
        '##########',
        '##########',
        '##########',
        '##########',
        '##########',
        '.########.',
        '..######..',
    ];
    const inEye = (col: number, row: number) => eyeShape[row]?.[col] === '#';
    const pupil = ['.##.', '####', '####', '.##.'];
    const writing = work?.phase === 'write';
    for (const [left, pupilCol, pupilRow] of [
        [23, writing ? 3 : 1, writing ? 5 : wearing.crown ? 5 : 1],
        [47, writing ? 3 : 5, writing ? 5 : 1],
    ] as const) {
        const top = 21 + h;
        for (let row = -1; row <= 10; row += 1) {
            for (let col = -1; col <= 10; col += 1) {
                if (inEye(col, row)) {
                    if (blinking) {
                        plot(left + col, top + row, c.skin[1]!);
                        continue;
                    }
                    const p = pupil[row - pupilRow]?.[col - pupilCol] === '#';
                    const glint = row === pupilRow + 1 && col === pupilCol + 1;
                    const shade = col + row > 13;
                    plot(left + col, top + row, p ? (glint ? c.shine : c.eye) : shade ? c.white[0] : c.white[1]);
                } else if (inEye(col - 1, row) || inEye(col + 1, row) || inEye(col, row - 1) || inEye(col, row + 1)) {
                    plot(left + col, top + row, blinking ? c.skin[1]! : c.outline);
                }
            }
        }
        if (blinking) {
            // A happy closed arch.
            for (const [col, row] of [[0, 6], [1, 5], [2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [7, 4], [8, 5], [9, 6]] as const) {
                plot(left + col, top + row, c.eye);
            }
        }
    }

    // Mouth: a wide smile with a fang pointing up from each tip, or
    // chattering away (fangs rising from the lower lip).
    if (mouth === -1) {
        // Pursed, thinking: "hmm".
        for (const [x, y] of [[37, 35], [38, 35], [39, 35], [40, 35], [41, 34]] as const) {
            plot(x, y + h, c.mouth);
        }
    } else if (mouth === -2) {
        // A delighted little "oh!".
        part(ellipse(40, 35.5, 2.3, 2), flat(c.mouth), true, h);
    } else if (mouth === 0) {
        const smile = [
            [33, 34], [34, 35], [35, 35], [36, 35], [37, 35], [38, 35], [39, 35], [40, 35],
            [41, 35], [42, 35], [43, 35], [44, 35], [45, 35], [46, 35], [47, 34],
        ] as const;
        for (const [x, y] of smile) {
            plot(x, y + h, c.mouth);
        }
        // Each fang stands on the last pixel of the smile.
        for (const x of [33, 47]) {
            plot(x, 33 + h, c.fang);
            plot(x, 32 + h, c.fang);
        }
    } else {
        const ry = [0, 1.4, 2.1, 2.8][mouth]!;
        const cy = 34 + ry * 0.4;
        part(
            ellipse(40, cy, 6.2, ry),
            (x, y) => (y + 0.5 > cy + ry * 0.2 && ry > 1.5 ? c.tongue : c.mouth),
            true,
            h,
        );
        const bottom = Math.floor(cy + ry - 0.5) + h;
        for (const x of [35, 45]) {
            plot(x, bottom, c.fang);
            plot(x, bottom - 1, c.fang);
        }
    }

    // A big knitted scarf wound twice round his neck, up over his chin.
    // Ribbed knit with gold stripes, lit along the top of each roll.
    const knit = (top: number) => (x: number, y: number) => (
        (x + 3) % 10 === 0 ? c.gold[1]! : y < top ? c.scarf[2]! : x % 3 === 0 ? c.scarf[0]! : c.scarf[1]!
    );
    if (wearing.scarf) {
        part(ellipse(40, 41.6, 19.5, 3.6), knit(39.4), true, h);
        part(ellipse(40, 37.4, 18, 3.4), (x, y) => knit(35.2)(x + 5, y), true, h);
    }

    // Pondering: the quill comes up and its feather taps his lips.
    if (work && work.phase !== 'write') {
        const tap = work.phase === 'think' ? Math.floor(work.now / 260) % 2 : 0;
        quill(56.5, 44.5, 45.5, 33 + tap, h);
        arm(50, 47, 53, 40.5);
    }

    if (wearing.crown) {
        drawCrown(h);
    }
    // The sceptre: held up by the right rope, or pointed while he talks.
    if (wearing.sceptre && !work) {
        if (pointing) {
            const up = mouth >= 2 ? -2 : 0;
            arm(50, 47, 57, 41);
            sceptre(57.5, 41, 70, 25 + up);
        } else {
            sceptre(rightRope + 5.5, 46, rightRope + 6.5, 30);
            // His fingers over the shaft, the rope behind.
            plot(rightRope + 5, 45, c.skin[1]!);
            plot(rightRope + 6, 45, c.skin[1]!);
        }
    }
    // His pet bat, hanging off the top of the right rope: it flaps when he talks.
    if (wearing.pet && !props.statue) {
        const bat = mouth >= 2 ? batOpen : batFolded;
        sprite(bat, rightRope + 2 - Math.floor(bat[0]!.length / 2), 0, batInks(c));
    }
    if (work?.phase === 'idea') {
        drawBulb(work.t, work.now);
    }
    render();
}

function drawCrown(h: number) {
    const shape = bounded((x, y) => {
        const [u, v] = crownFrame(x, y);
        if (Math.abs(u) > crown.halfWidth || v < 0) {
            return false;
        }
        if (v <= crown.band) {
            return true;
        }
        const spike = nearestSpike(u);
        const height = crown.spikeHeight(spike);
        const across = Math.abs(u - spike) / crown.spikeHalf;
        return across <= 1 && v - crown.band <= height * (1 - across);
    }, crownBounds(-crown.halfWidth, 0, crown.halfWidth, crown.band + 11));
    part(shape, (x, y) => {
        const [u, v] = crownFrame(x, y);
        if (v <= crown.band) {
            // The band: a bright upper rim, a shadowed lower edge.
            return v > crown.band - 1.3 ? c.gold[2]! : v < 1.6 ? c.gold[0]! : c.gold[1]!;
        }
        // Spikes catch the light on their left faces.
        return u < nearestSpike(u) ? c.gold[2]! : c.gold[1]!;
    }, true, h);

    // A pearl on every point and jewels set in the band.
    const blob = (cu: number, cv: number, r: number, ramp: string[]) => {
        part(bounded((x, y) => {
            const [u, v] = crownFrame(x, y);
            return (u - cu) ** 2 + (v - cv) ** 2 <= r * r;
        }, crownBounds(cu - r, cv - r, cu + r, cv + r)), (x, y) => {
            const [u, v] = crownFrame(x, y);
            return u - cu + (cv - v) < -0.4 ? ramp[1]! : ramp[0]!;
        }, true, h);
    };
    for (const spike of crown.spikes) {
        blob(spike, crown.band + crown.spikeHeight(spike) - 0.9, 1.5, c.pearl);
    }
    for (const [u, ramp] of [[-12, c.ruby], [0, c.sapphire], [12, c.ruby]] as const) {
        blob(u, crown.band / 2, 1.9, [...ramp]);
    }
}

function render() {
    const canvas = canvasEl.value;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
        return;
    }
    canvas.width = art.width;
    canvas.height = art.height;
    ctx.clearRect(0, 0, art.width, art.height);
    for (let y = 0; y < art.height; y += 1) {
        for (let x = 0; x < art.width; x += 1) {
            const color = pixels[y]![x];
            if (color) {
                ctx.fillStyle = props.statue ? toStone(color) : color;
                ctx.fillRect(x, y, 1, 1);
            }
        }
    }
}

// Mouth shapes cycled while talking: never quite regular, like speech.
const talkCycle = [2, 3, 1, 3, 2, 0, 2, 3, 3, 1, 0, 2];
let talkStep = 0;
let lastTalk = 0;

// Only redraw when something visible changed, and not at all while he's off
// screen (the peeking overlord spends most of its time hidden).
let lastFrameKey = '';
let onScreen = true;
let visibility: IntersectionObserver | null = null;

function frameKey(now: number, mouth: number, blinking: boolean, bob: number, kick: [number, number], work: Work | null): string {
    const parts: Array<string | number | boolean> = [
        mouth, blinking, bob, Math.round(kick[0] * 16), Math.round(kick[1] * 16), Math.round(cloakLag * 4),
        currentLevel.value,
        claimed.value.length,
        disabled.value.join('|'),
    ];
    if (work) {
        parts.push(
            work.phase,
            work.phase === 'write' ? Math.floor(work.t * lineCount * lineLength) : 0,
            Math.floor(now / 90) % 2,
            Math.floor(now / 260) % 2,
            work.phase === 'idea' ? Math.round(Math.min(1, 0.45 + work.t * 5) * 10) : 0,
            Math.floor(now / 140) % 3,
        );
    }
    return parts.join(',');
}

function drawIfChanged(now: number, mouth: number, blinking: boolean, bob: number, kick: [number, number], work: Work | null = null) {
    const key = frameKey(now, mouth, blinking, bob, kick, work);
    if (key === lastFrameKey) {
        return;
    }
    lastFrameKey = key;
    draw(mouth, blinking, bob, kick, work);
}

function tick() {
    const now = performance.now();
    updateCloakLag(now);
    if (!onScreen) {
        return;
    }
    if (props.still || props.statue) {
        // Once, at rest; again only if something about him changes.
        drawIfChanged(now, 0, false, 0, [0, 0]);
        return;
    }
    if (now >= nextBlink) {
        blinkUntil = now + 160;
        nextBlink = now + 2500 + Math.random() * 3500;
    }
    const blinking = now < blinkUntil;
    if (now >= nextKick) {
        kickStart = now;
        nextKick = now + kickDuration + 3000 + Math.random() * 3000;
    }
    const kick = kickLift(now);
    if (props.working && !props.talking) {
        const work = workAt(now);
        const mouth = work.phase === 'think' ? -1 : work.phase === 'idea' ? -2 : 0;
        // Head bowed a touch over the page while he writes.
        drawIfChanged(now, mouth, blinking, work.phase === 'write' ? 1 : 0, kick, work);
    } else if (props.talking) {
        if (now - lastTalk >= 110) {
            lastTalk = now;
            talkStep = (talkStep + 1) % talkCycle.length;
        }
        const mouth = talkCycle[talkStep]!;
        drawIfChanged(now, mouth, blinking, mouth >= 2 ? -1 : 0, kick);
    } else {
        drawIfChanged(now, 0, blinking, 0, kick);
    }
}

onMounted(() => {
    tick();
    // Fast enough for the kicks to read as a swing rather than a jump.
    frameTimer = window.setInterval(tick, 70);
    if (canvasEl.value && 'IntersectionObserver' in window) {
        visibility = new IntersectionObserver(([entry]) => {
            onScreen = entry?.isIntersecting ?? true;
        });
        visibility.observe(canvasEl.value);
    }
});

onBeforeUnmount(() => {
    if (frameTimer !== null) {
        window.clearInterval(frameTimer);
    }
    visibility?.disconnect();
});

watch(() => props.talking, tick);
watch(() => props.working, (working) => {
    if (working) {
        workStart = performance.now();
    }
    tick();
});
</script>

<style scoped>
.overlord-goblin {
    display: block;
    image-rendering: pixelated;
}
</style>
