<template>
    <canvas
        ref="canvasEl"
        class="overlord-goblin"
        :style="{ width: `${art.width * scale}px`, height: `${art.height * scale}px` }"
        aria-hidden="true"
    />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { overlordArt as art, ropeColors } from './overlordArt.js';

/**
 * The overlord: a chubby, friendly little goblin sitting on a cushioned rope
 * swing, holding on to the ropes. Shaded pixel art at a much finer grain than
 * the scouts in the forest. While `talking` his mouth chatters and his head
 * bobs; otherwise he blinks (happy closed eyes) now and then.
 */
const props = withDefaults(defineProps<{
    talking?: boolean;
    scale?: number;
}>(), {
    talking: false,
    scale: 3,
});

const canvasEl = ref<HTMLCanvasElement | null>(null);

const c = {
    outline: '#26341a',
    // Cel shading like the sticker: shade, base, highlight.
    skin: ['#5e9a2a', '#8cc63e', '#a9da62'],
    earInner: ['#d45f88', '#ec7fa4', '#f6a6c2'],
    eye: '#1d1d1d',
    shine: '#ffffff',
    blush: '#f4a3b8',
    mouth: '#5a1a22',
    tongue: '#e8798a',
    fang: '#ffffff',
    wood: ['#5b3a1e', '#7a5030', '#9a6a40', '#b88654'],
    cushion: ['#3a1c60', '#5a2d91', '#7b48b8', '#9a6ad0'],
    gold: ['#9c6b22', '#d9a441', '#f2cf6b'],
    ruby: ['#a3243c', '#f07a8a'],
    sapphire: ['#2f4fae', '#8ab0f0'],
    pearl: ['#d8cdb4', '#fff6e0'],
};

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

function nearestSpike(u: number): number {
    return crown.spikes.reduce((best, c) => (Math.abs(u - c) < Math.abs(u - best) ? c : best));
}

type Shape = (x: number, y: number) => boolean;
type Shade = (x: number, y: number) => string;

let pixels: string[][] = [];
let frameTimer: number | null = null;
let blinkUntil = 0;
let nextBlink = performance.now() + 2500;

function ellipse(cx: number, cy: number, rx: number, ry: number): Shape {
    return (x, y) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1;
}

function union(...shapes: Shape[]): Shape {
    return (x, y) => shapes.some((shape) => shape(x, y));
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

/** A rounded stroke from (x1, y1) to (x2, y2): arms. */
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
    for (let y = 0; y < art.height; y += 1) {
        for (let x = 0; x < art.width; x += 1) {
            if (shape(x, y - dy)) {
                plot(x, y, shade(x, y - dy));
            } else if (outline && (shape(x - 1, y - dy) || shape(x + 1, y - dy)
                || shape(x, y - dy - 1) || shape(x, y - dy + 1))) {
                plot(x, y, c.outline);
            }
        }
    }
}

/** A twisted rope from the top of the art down to `bottom`. */
function rope(left: number, bottom: number, top = 0) {
    for (let y = top; y <= bottom; y += 1) {
        plot(left, y, ropeColors.outline);
        plot(left + 1, y, y % 3 === 2 ? ropeColors.dark : ropeColors.light);
        plot(left + 2, y, y % 3 === 0 ? ropeColors.dark : ropeColors.light);
        plot(left + 3, y, ropeColors.outline);
    }
}

function draw(mouth: number, blinking: boolean, bob: number) {
    pixels = Array.from({ length: art.height }, () => Array<string>(art.width).fill(''));
    const h = bob; // head offset while talking
    const [leftRope, rightRope] = art.ropes;

    // The swing: a plank seat hung from two ropes, knotted underneath.
    part(polygon([[12, 61], [68, 61], [68, 65], [12, 65]]), (x, y) => (y === 61 ? c.wood[3]! : y === 64 ? c.wood[1]! : c.wood[2]!));
    for (const [x, y] of [[20, 63], [21, 63], [22, 63], [45, 62], [46, 62], [58, 63], [59, 63]] as const) {
        plot(x, y, c.wood[1]!); // grain
    }
    rope(leftRope, 66);
    rope(rightRope, 66);
    for (const ropeX of [leftRope, rightRope]) {
        part(ellipse(ropeX + 2, 67.5, 2.6, 1.8), lit(ropeX + 1.5, 67, 2.6, 1.8, [ropeColors.dark, ropeColors.dark, ropeColors.light, ropeColors.light]));
    }
    // A plump purple cushion with gold tassels.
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

    // Body, arms and legs as one silhouette: limbs are rounded stumps that
    // grow out of the body with no outline between them. The arms rest on the
    // ropes; the legs hang from the outer corners of his underside.
    const torso = union(ellipse(40, 51.5, 11.5, 8.5), ellipse(40, 46.5, 8.5, 6));
    const limbs: Array<[Shape, Shade]> = [
        // Arms reach just past the ropes (they hold on from behind).
        [capsule(34, 50, leftRope - 0.5, 45, 2.6), cel(26, 46.5, 9, 3.5, c.skin)],
        [capsule(46, 50, rightRope + 4.5, 45, 2.6), cel(54, 46.5, 9, 3.5, c.skin)],
        [capsule(32, 55.5, 31.5, 61.5, 2.8), cel(31.5, 59, 3, 4, c.skin)],
        [capsule(48, 55.5, 48.5, 61.5, 2.8), cel(48.5, 59, 3, 4, c.skin)],
    ];
    const torsoShade = cel(40, 49, 11.5, 12, c.skin);
    part(
        union(torso, ...limbs.map(([shape]) => shape)),
        (x, y) => (torso(x, y) ? torsoShade : limbs.find(([shape]) => shape(x, y))![1])(x, y),
    );
    // The ropes pass in front of his hands, and his fingers curl round them.
    for (const ropeX of [leftRope, rightRope]) {
        rope(ropeX, 50, 40);
        for (const x of [ropeX + 1, ropeX + 2]) {
            plot(x, 44, c.outline);
            plot(x, 45, c.skin[1]!);
            plot(x, 46, c.skin[0]!);
            plot(x, 47, c.outline);
        }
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
    part(polygon(flatEar), cel(14, 28, 10, 7, c.skin), true, h);
    part(polygon(mirror(leftEar)), cel(66, 22, 10, 10, c.skin), true, h);
    part(polygon(flatEarInner), cel(15, 29, 7, 5, c.earInner), false, h);
    part(polygon(mirror(leftEarInner)), cel(65, 22, 7, 7, c.earInner), false, h);

    // A big round head, a little wider at the cheeks.
    const head = union(ellipse(40, 25, 20, 16.5), ellipse(40, 31, 21, 11));
    part(head, cel(40, 26, 21, 17, c.skin), true, h);

    // Eyes: shiny black beads set low and wide, or happy arches while blinking.
    for (const ex of [28, 52]) {
        const x0 = Math.floor(ex);
        if (blinking) {
            for (const [x, y] of [[-2, 1], [-1, 0], [0, 0], [1, 1]] as const) {
                plot(x0 + x, 25 + y + h, c.eye);
            }
        } else {
            // A hand-placed 5×5 circle with a glint up and to the left.
            const dot = ['.###.', '#####', '#####', '#####', '.###.'];
            dot.forEach((row, dy) => {
                [...row].forEach((cell, dx) => {
                    if (cell === '#') {
                        plot(x0 - 2 + dx, 24 + dy + h, dx === 1 && dy === 1 ? c.shine : c.eye);
                    }
                });
            });
        }
    }
    // Rosy cheeks.
    // Just under each eye, nudged a pixel outwards.
    for (const bx of [24, 51]) {
        ['.####.', '######', '.####.'].forEach((row, dy) => {
            [...row].forEach((cell, dx) => {
                if (cell === '#') {
                    plot(bx + dx, 30 + dy + h, c.blush);
                }
            });
        });
    }

    // Mouth: a wide smile with a fang pointing up from each tip, or
    // chattering away (fangs rising from the lower lip).
    if (mouth === 0) {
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

    drawCrown(h);
    render();
}

function drawCrown(h: number) {
    const shape: Shape = (x, y) => {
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
    };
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
        part((x, y) => {
            const [u, v] = crownFrame(x, y);
            return (u - cu) ** 2 + (v - cv) ** 2 <= r * r;
        }, (x, y) => {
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
                ctx.fillStyle = color;
                ctx.fillRect(x, y, 1, 1);
            }
        }
    }
}

// Mouth shapes cycled while talking: never quite regular, like speech.
const talkCycle = [2, 3, 1, 3, 2, 0, 2, 3, 3, 1, 0, 2];
let talkStep = 0;

function tick() {
    const now = performance.now();
    if (now >= nextBlink) {
        blinkUntil = now + 160;
        nextBlink = now + 2500 + Math.random() * 3500;
    }
    const blinking = now < blinkUntil;
    if (props.talking) {
        talkStep = (talkStep + 1) % talkCycle.length;
        const mouth = talkCycle[talkStep]!;
        draw(mouth, blinking, mouth >= 2 ? -1 : 0);
    } else {
        draw(0, blinking, 0);
    }
}

onMounted(() => {
    tick();
    frameTimer = window.setInterval(tick, 110);
});

onBeforeUnmount(() => {
    if (frameTimer !== null) {
        window.clearInterval(frameTimer);
    }
});

watch(() => props.talking, tick);
</script>

<style scoped>
.overlord-goblin {
    display: block;
    image-rendering: pixelated;
}
</style>
