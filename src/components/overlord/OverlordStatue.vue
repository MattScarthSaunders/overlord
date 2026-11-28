<template>
    <canvas
        ref="canvasEl"
        class="overlord-statue"
        :style="{
            width: `${(width / detail) * scale}px`,
            height: `${(height / detail) * scale}px`,
            transform: `translateX(${footShift * scale}px)`,
        }"
        aria-hidden="true"
    />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { statueTrace, statueTraceSize } from './statueTrace.js';

/**
 * The overlord's statue (level 100), carved the way he'd like to be
 * remembered: a classical emperor's pose (traced from a photo of one, see
 * scripts/trace-statue.py), arm raised to point the way, drapery over the
 * other arm, armour and kilt, the head as carved. Over the trace go his
 * goblin ears (and the cherub's), his crown, his scarf and the sceptre in his
 * other hand. All in stone,
 * drawn once.
 */
withDefaults(defineProps<{ scale?: number }>(), { scale: 3 });

// The canvas is `detail` times the art's resolution (for the trace's sake);
// shapes are still given in art pixels, and drawn finely.
const { width, height, detail } = statueTraceSize;
const canvasEl = ref<HTMLCanvasElement | null>(null);

// He stands off to one side of the canvas (his pointing arm takes the room on
// the left): shift him so his feet are over the middle, on the plinth (art px).
const footShift = (() => {
    const bottom = [...statueTrace].reverse().find((row) => /[0-5]/.test(row)) ?? '';
    const from = bottom.search(/[0-5]/);
    const to = bottom.length - 1 - [...bottom].reverse().join('').search(/[0-5]/);
    return (width / 2 - (from + to) / 2) / detail;
})();

// Stone, dark to light, and the carved outline.
const stone = ['#3f403c', '#5c5d57', '#7b7c74', '#9b9b91', '#bdbcb0', '#d6d4c8'];
const outline = '#262622';
// Each material is a slice of the stone, so they read apart: the skin a
// touch lighter, the cloth darker, the gold brightest.
const skin = stone.slice(2, 6);
const cloth = stone.slice(1, 4);
const cape = ['#2e2f2b', stone[0]!, stone[1]!];
const gold = stone.slice(2, 6);
const ermine = stone.slice(3, 6);

type Shape = (x: number, y: number) => boolean;
type Shade = (x: number, y: number) => string;

let pixels: string[][] = [];

/** One art pixel (a block of canvas pixels). */
function plot(x: number, y: number, color: string) {
    const px = Math.round(x) * detail;
    const py = Math.round(y) * detail;
    for (let dy = 0; dy < detail; dy += 1) {
        for (let dx = 0; dx < detail; dx += 1) {
            if (px + dx >= 0 && py + dy >= 0 && px + dx < width && py + dy < height) {
                pixels[py + dy]![px + dx] = color;
            }
        }
    }
}

/** A canvas pixel's place in art pixels (the shapes' units). */
function art(n: number): number {
    return (n + 0.5) / detail - 0.5;
}

function ellipse(cx: number, cy: number, rx: number, ry: number): Shape {
    return (x, y) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1;
}

function polygon(points: Array<[number, number]>): Shape {
    return (x, y) => {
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
    };
}

function capsule(x1: number, y1: number, x2: number, y2: number, r: number): Shape {
    return (x, y) => {
        const px = x + 0.5;
        const py = y + 0.5;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
        return (px - (x1 + t * dx)) ** 2 + (py - (y1 + t * dy)) ** 2 <= r * r;
    };
}

function union(...shapes: Shape[]): Shape {
    return (x, y) => shapes.some((shape) => shape(x, y));
}

/** Round-body shading lit from the top left, in as many bands as the ramp has. */
function lit(cx: number, cy: number, rx: number, ry: number, ramp: string[]): Shade {
    return (x, y) => {
        const t = -0.55 * ((x + 0.5 - cx) / rx) - 0.75 * ((y + 0.5 - cy) / ry);
        const band = Math.floor(((t + 1.1) / 2.2) * ramp.length);
        return ramp[Math.max(0, Math.min(ramp.length - 1, band))]!;
    };
}

/** Fill a shape (finely) with a 1px carved outline round it. */
function part(shape: Shape, shade: Shade, withOutline = true) {
    const inside = (x: number, y: number) => shape(art(x), art(y));
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (inside(x, y)) {
                pixels[y]![x] = shade(art(x), art(y));
            } else if (withOutline && (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1))) {
                pixels[y]![x] = outline;
            }
        }
    }
}

/** Fill a shape (finely), outlined only where it meets empty space. */
function carve(shape: Shape, shade: Shade) {
    const inside = (x: number, y: number) => shape(art(x), art(y));
    const empty = (x: number, y: number) => !pixels[y]?.[x];
    const filled: Array<[number, number]> = [];
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (inside(x, y)) {
                filled.push([x, y]);
            }
        }
    }
    for (const [x, y] of filled) {
        pixels[y]![x] = shade(art(x), art(y));
    }
    for (const [x, y] of filled) {
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
            if (nx >= 0 && ny >= 0 && nx < width && ny < height && empty(nx, ny) && !inside(nx, ny)) {
                pixels[ny]![nx] = outline;
            }
        }
    }
}

function line(x0: number, y0: number, x1: number, y1: number, color: string) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i += 1) {
        plot(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, color);
    }
}

/** A limb: a thick rounded stroke, lit like the rest of him. */
function limb(x1: number, y1: number, x2: number, y2: number, r: number) {
    part(capsule(x1, y1, x2, y2, r), lit((x1 + x2) / 2, (y1 + y2) / 2, r * 2, Math.abs(y2 - y1) / 2 + r, skin));
}

function draw() {
    pixels = Array.from({ length: height }, () => Array<string>(width).fill(''));

    // Goblin ears, carved on (drawn first, so the head covers their roots). His are the overlord's: acorns on their sides,
    // tipping up and out, scaled to the carved head.
    const overlordEar: Array<[number, number]> = [
        [24, 16], [18, 14], [12, 12.5], [4, 10.5], [5.5, 14], [7, 18.5], [9.5, 23.5],
        [12.5, 27.5], [16.5, 30.5], [20.5, 32], [23.5, 32.5],
    ];
    const overlordEarInner: Array<[number, number]> = [
        [22, 19], [17, 17], [12, 15.5], [8, 14.5], [9.5, 18.5], [12, 23], [15.5, 26.5], [21, 29.5],
    ];
    const earAt = (points: Array<[number, number]>, side: 1 | -1) => points.map(
        // Rooted just inside the head (it covers them), as long as ever, 3/4 as deep.
        ([x, y]) => [55 - side * (5 + (24 - x) * 0.42 * 1.07), 26 + (y - 24) * 0.42 * 0.75] as [number, number],
    );
    for (const side of [1, -1] as const) {
        part(polygon(earAt(overlordEar, side)), lit(55 - side * 10, 25, 5, 5, skin));
        part(polygon(earAt(overlordEarInner, side)), lit(55 - side * 10, 25, 4, 4, stone.slice(1, 4)), false);
    }
    // The traced statue, at full detail, outlined.
    const traced = (x: number, y: number) => {
        const shade = statueTrace[y]?.[x];
        return shade !== undefined && shade !== '.';
    };
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (traced(x, y)) {
                pixels[y]![x] = stone[Number(statueTrace[y]![x])]!;
            } else if (!pixels[y]![x] && (traced(x - 1, y) || traced(x + 1, y) || traced(x, y - 1) || traced(x, y + 1))) {
                // Outlined only against empty space: no seam where the ears join.
                pixels[y]![x] = outline;
            }
        }
    }

    // The cherub's are a camp goblin's: out from the sides of its head, the
    // top edge an S (dipping, then sweeping up to the tip), the underside
    // rounding up into it (over the leg it hugs).
    const cherubEar: Array<[number, number]> = [
        [36.8, 96], [35.9, 96.4], [35.1, 96.2], [34.4, 95.6], [33.8, 94.9],
        [33.4, 95.2], [33.5, 96.3], [34, 97.4], [34.8, 98.3], [35.8, 98.9], [36.8, 99.2],
    ];
    // Carved from the head: no fill or outline over the head itself, so they
    // grow out of it, seamless (outlined only against the leg and the air).
    const cherubHead = (x: number, y: number) => traced(x, y) && x >= 71 && x <= 80 && y >= 190 && y <= 201;
    for (const [ear, light] of [
        [polygon(cherubEar), 34.5],
        [polygon(cherubEar.map(([x, y]) => [76.8 - x, y] as [number, number])), 41],
    ] as const) {
        const shade = lit(light, 96, 2.5, 2.5, skin.slice(0, 3));
        const inside = (x: number, y: number) => ear(art(x), art(y));
        for (let y = 184; y < 206; y += 1) {
            for (let x = 60; x < 96; x += 1) {
                if (cherubHead(x, y)) {
                    continue;
                }
                if (inside(x, y)) {
                    pixels[y]![x] = shade(art(x), art(y));
                } else if (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1)) {
                    pixels[y]![x] = outline;
                }
            }
        }
    }

    // His crown: a slim band of six points, set at a rakish tilt.
    const tilt = (15 * Math.PI) / 180;
    const crownAt = (x: number, y: number): [number, number] => {
        const dx = x + 0.5 - 54;
        const dy = y + 0.5 - 21.6;
        return [dx * Math.cos(tilt) + dy * Math.sin(tilt), -dx * Math.sin(tilt) + dy * Math.cos(tilt)];
    };
    const points = [-5.75, -3.45, -1.15, 1.15, 3.45, 5.75];
    const crownShape: Shape = (x, y) => {
        const [u, v] = crownAt(x, y);
        if (Math.abs(u) > 6.9 || v > 0 || v < -6) {
            return false;
        }
        if (v >= -2) {
            return true;
        }
        return points.some((p) => {
            const across = Math.abs(u - p) / 1.15;
            return across <= 1 && v >= -2 - 3.6 * (1 - across);
        });
    };
    part(crownShape, (x, y) => {
        const [u, v] = crownAt(x, y);
        if (v >= -0.7) {
            return gold[0]!;
        }
        if (v >= -2) {
            return v < -1.6 ? gold[3]! : gold[1]!;
        }
        // Each point lit on its left face.
        const p = points.reduce((best, q) => (Math.abs(u - q) < Math.abs(u - best) ? q : best));
        return u < p ? gold[3]! : gold[1]!;
    });

    // The scarf, the overlord's own: a big ribbed knit wound twice round his
    // neck, each roll lit along its top, a stripe here and there, and its end
    // hanging down his front, striped across and fringed.
    const knit = (top: number) => (x: number, y: number) => {
        const col = Math.floor(x * 2);
        return col % 9 === 0 ? stone[4]! : y < top ? stone[3]! : col % 3 === 0 ? stone[1]! : stone[2]!;
    };
    part(polygon([[48.4, 34], [52.6, 34], [53.6, 45], [49, 45.5]]), (x, y) => (
        Math.floor(y * 2) % 5 === 0 ? stone[4]! : Math.floor(x * 2) % 3 === 0 ? stone[1]! : stone[2]!
    ));
    for (let x = 49; x <= 53; x += 1) {
        plot(x, 46, stone[2]!);
    }
    part(ellipse(54.5, 35.6, 8, 1.9), knit(34.4));
    part(ellipse(54.5, 33.4, 6.6, 1.8), (x, y) => knit(32.3)(x + 1.5, y));

    // The sceptre in his other hand, carved in the same stone as the rest:
    // lit from the left in the statue's own mid tones, flecked like the
    // trace, and outlined only against the air (not across his body).
    const fleck = (x: number, y: number) => ((Math.floor(x * 2) * 7 + Math.floor(y * 2) * 13) % 11 === 0 ? -1 : 0);
    const carvedShade = (cx: number, cy: number, rx: number, ry: number): Shade => {
        const base = lit(cx, cy, rx, ry, ['1', '2', '3', '4']);
        return (x, y) => stone[Math.max(1, Number(base(x, y)) + fleck(x, y))]!;
    };
    carve(capsule(67, 74, 73.6, 41, 0.9), carvedShade(70, 58, 1.2, 18));
    carve(ellipse(74, 39, 2.2, 2.2), carvedShade(73.4, 38.4, 2.2, 2.2));
    carve(ellipse(69, 65.5, 2.3, 2.1), carvedShade(68.4, 65, 2.3, 2.1));

    render();
}

function render() {
    const canvas = canvasEl.value;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
        return;
    }
    canvas.width = width;
    canvas.height = height;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const color = pixels[y]![x];
            if (color) {
                ctx.fillStyle = color;
                ctx.fillRect(x, y, 1, 1);
            }
        }
    }
}

onMounted(draw);
</script>

<style scoped>
.overlord-statue {
    display: block;
    image-rendering: pixelated;
}
</style>
