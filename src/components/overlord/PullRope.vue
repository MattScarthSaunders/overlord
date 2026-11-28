<template>
    <!--
        Drops in from above on load, swinging, and settles. Brushing it with
        the cursor sets it swinging again; it tugs down when pulled.
    -->
    <div class="pull-rope" data-rope>
        <div class="rope-sway">
            <button
                type="button"
                class="rope-pull"
                :class="{ 'is-tugged': tugged }"
                aria-label="Pull for assistance"
                @click="pull"
                @pointerenter="brush"
            >
                <!--
                    The cord in linked lengths, each swinging a beat behind the
                    one above it, so a ripple runs down the rope.
                -->
                <span ref="link0" class="rope-seg">
                    <canvas ref="seg0" class="rope-art" aria-hidden="true" />
                    <span ref="link1" class="rope-seg">
                        <canvas ref="seg1" class="rope-art" aria-hidden="true" />
                        <span ref="link2" class="rope-seg">
                            <canvas ref="seg2" class="rope-art" aria-hidden="true" />
                            <span ref="link3" class="rope-seg">
                                <canvas ref="seg3" class="rope-art" aria-hidden="true" />
                                <canvas ref="tasselEl" class="rope-art" aria-hidden="true" />
                                <!-- A note tied on with twine. -->
                                <span class="rope-note" aria-hidden="true">
                                    <canvas ref="noteEl" class="note-art" />
                                    <span class="note-text">pull for<br>assistance</span>
                                </span>
                            </span>
                        </span>
                    </span>
                </span>
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * A bell-pull hanging from the top of the window: a twisted rope ending in a
 * tassel, with a note tied on. Pulling it (a click) tugs it down and calls
 * for the overlord.
 */
const emit = defineEmits<{ pull: [] }>();

const seg0 = ref<HTMLCanvasElement | null>(null);
const seg1 = ref<HTMLCanvasElement | null>(null);
const seg2 = ref<HTMLCanvasElement | null>(null);
const seg3 = ref<HTMLCanvasElement | null>(null);
const tasselEl = ref<HTMLCanvasElement | null>(null);
const link0 = ref<HTMLElement | null>(null);
const link1 = ref<HTMLElement | null>(null);
const link2 = ref<HTMLElement | null>(null);
const link3 = ref<HTMLElement | null>(null);
const noteEl = ref<HTMLCanvasElement | null>(null);
const tugged = ref(false);
let pulling = false;

const scale = 3;
// Art-pixel layout of the rope: a long twisted cord, a wrapped knot, a tassel.
const segments = 4;
const segmentRows = 8; // the cord is segments × segmentRows long
// More cord above the window's top edge, out of sight, so a tug never shows
// where it ends.
const hiddenRows = 12;
const knotRows = 4;
const tasselRows = 12;
const ropeWidth = 11;

const colors = {
    outline: '#2a1a0c',
    cord: '#c9a56a',
    cordLight: '#e6cc92',
    cordDark: '#8f6d3a',
    gold: '#d9a441',
    goldLight: '#f2cf6b',
    goldDark: '#9a6a22',
    tassel: '#9c2b1c',
    tasselLight: '#c4442c',
    tasselDark: '#661a10',
    paper: '#e8d6a8',
    paperLight: '#f4e7c2',
    paperDark: '#bfa572',
    twine: '#e2c58c',
    twineDark: '#5a3f1e',
};

function canvasFor(canvas: HTMLCanvasElement, width: number, height: number) {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * scale}px`;
    canvas.style.height = `${height * scale}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return null;
    }
    ctx.clearRect(0, 0, width, height);
    return (x: number, y: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
    };
}

function drawRope() {
    const middle = Math.floor(ropeWidth / 2);
    // The cord: three strands twisted together, so light and shade run in
    // diagonals down it (continuing from one length to the next).
    [seg0, seg1, seg2, seg3].forEach((segment, i) => {
        const canvas = segment.value;
        const rows = i === 0 ? hiddenRows + segmentRows : segmentRows;
        const plot = canvas ? canvasFor(canvas, ropeWidth, rows) : null;
        if (!plot) {
            return;
        }
        for (let r = 0; r < rows; r += 1) {
            const y = (i === 0 ? 0 : hiddenRows) + i * segmentRows + r;
            plot(middle - 2, r, colors.outline);
            plot(middle + 2, r, colors.outline);
            for (let x = middle - 1; x <= middle + 1; x += 1) {
                const twist = (y + (x - middle) + 3) % 3;
                plot(x, r, twist === 0 ? colors.cordLight : twist === 1 ? colors.cord : colors.cordDark);
            }
        }
    });
    const canvas = tasselEl.value;
    const plot = canvas ? canvasFor(canvas, ropeWidth, knotRows + tasselRows) : null;
    if (!plot) {
        return;
    }
    // The knot: a gold wrapping, a little wider than the cord.
    const knotTop = 0;
    for (let r = 0; r < knotRows; r += 1) {
        const half = r === 0 || r === knotRows - 1 ? 2 : 3;
        plot(middle - half - 1, knotTop + r, colors.outline);
        plot(middle + half + 1, knotTop + r, colors.outline);
        for (let x = middle - half; x <= middle + half; x += 1) {
            const lit = x < middle;
            const band = r === 1 ? colors.goldLight : r === knotRows - 1 ? colors.goldDark : colors.gold;
            plot(x, knotTop + r, lit && r !== knotRows - 1 ? (r === 1 ? colors.goldLight : colors.gold) : band === colors.goldLight ? colors.gold : colors.goldDark);
        }
    }
    // The tassel: strands flaring out below the knot, ragged at the ends.
    const tasselTop = knotTop + knotRows;
    for (let r = 0; r < tasselRows; r += 1) {
        const half = Math.min(4, 2 + Math.floor(r / 3));
        const y = tasselTop + r;
        for (let x = middle - half; x <= middle + half; x += 1) {
            const edge = x === middle - half || x === middle + half;
            // Ragged ends: some strands stop short.
            if (r >= tasselRows - 3 && (x * 7 + r) % 3 === 0) {
                continue;
            }
            const strand = (x - middle + 8) % 2 === 0;
            const color = edge
                ? colors.outline
                : r === 0
                    ? colors.tasselDark
                    : strand
                        ? (x < middle ? colors.tasselLight : colors.tassel)
                        : colors.tasselDark;
            plot(x, y, color);
        }
        // An outline under the lowest strands.
        if (r === tasselRows - 1) {
            for (let x = middle - half + 1; x < middle + half; x += 1) {
                if ((x * 7 + r) % 3 !== 0) {
                    plot(x, y, colors.tasselDark);
                }
            }
        }
    }
}

function drawNote() {
    const canvas = noteEl.value;
    if (!canvas) {
        return;
    }
    // The canvas starts on the cord: a loop of twine round it, a length of
    // twine down to the note's corner, then the paper.
    const pad = 5;
    const width = 30;
    const height = 15;
    const plot = canvasFor(canvas, pad + width, height + 4);
    if (!plot) {
        return;
    }
    const paper = (x: number, y: number, color: string) => plot(x + pad, y, color);
    // The loop round the cord: a band across it.
    for (let x = 0; x <= 3; x += 1) {
        plot(x, 0, colors.twineDark);
        plot(x, 1, colors.twine);
        plot(x, 2, colors.twineDark);
    }
    // The twine down to the note, shadowed underneath.
    for (let i = 0; i <= 4; i += 1) {
        const x = 4 + i;
        const y = 1 + Math.round(i * 0.75);
        plot(x, y, colors.twine);
        plot(x, y + 1, colors.twineDark);
    }
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            // A dog-eared corner at the bottom right; ragged bottom edge.
            const dogEar = x + (height - 1 - y) > width + height - 6;
            const torn = y === height - 1 && (x * 5) % 7 === 0;
            if (dogEar || torn) {
                continue;
            }
            const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1
                || x + (height - 1 - y) === width + height - 6;
            let color = colors.paper;
            if (edge) {
                color = colors.paperDark;
            } else if (y === 1 || x === 1) {
                color = colors.paperLight;
            } else if ((x * 13 + y * 7) % 23 === 0) {
                color = colors.paperDark;
            }
            paper(x, y + 4, color);
        }
    }
    // Where the twine's tied through it.
    paper(2, 5, colors.outline);
}

/** A tug down, then the overlord is called. */
function pull() {
    if (pulling) {
        return;
    }
    pulling = true;
    tugged.value = true;
    window.setTimeout(() => emit('pull'), 260);
    window.setTimeout(() => {
        tugged.value = false;
        pulling = false;
    }, 520);
}

// ----- Swinging -----
// The rope swings as a damped pendulum from where it's tied above the
// window. Each lower length follows the top's swing a beat later (and a
// little wider), so a ripple runs down it. Left alone it settles over
// about 20 seconds; brushing it with the cursor shoves it the way the
// cursor was going.
const period = 3.6; // seconds per swing
const stiffness = (2 * Math.PI / period) ** 2;
const damping = 0.3; // the swing dies away as e^(-0.15 t): ~5% after 20s
const lag = 0.32; // seconds each length trails the one above
const widen = [1, 1.3, 1.6, 1.9]; // how far each length swings, relative to the top
const startAngle = 3; // degrees, as it drops in
let angle = 0;
let velocity = 0;
let history: Array<{ t: number; angle: number }> = [];
let frame = 0;
let lastTime = 0;
const stillMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The top's angle `ago` seconds back. */
function angleAgo(now: number, ago: number): number {
    const t = now - ago;
    for (let i = history.length - 1; i > 0; i -= 1) {
        const a = history[i - 1]!;
        const b = history[i]!;
        if (a.t <= t) {
            const k = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
            return a.angle + (b.angle - a.angle) * k;
        }
    }
    return history[0]?.angle ?? 0;
}

function tick(time: number) {
    const now = time / 1000;
    const dt = Math.min(0.05, lastTime ? now - lastTime : 0.016);
    lastTime = now;
    velocity += (-stiffness * angle - damping * velocity) * dt;
    angle += velocity * dt;
    history.push({ t: now, angle });
    while (history.length > 2 && history[1]!.t < now - lag * 4) {
        history.shift();
    }
    // Each length's swing, as a turn relative to the one above it.
    let above = 0;
    [link0, link1, link2, link3].forEach((link, i) => {
        const swing = angleAgo(now, i * lag) * widen[i]!;
        if (link.value) {
            link.value.style.transform = `rotate(${(swing - above).toFixed(3)}deg)`;
        }
        above = swing;
    });
    // Settled: stop until it's brushed again.
    const settled = history.every((h) => Math.abs(h.angle) < 0.02) && Math.abs(velocity) < 0.05;
    if (settled) {
        frame = 0;
        lastTime = 0;
        return;
    }
    frame = requestAnimationFrame(tick);
}

function swing() {
    if (!frame && !stillMotion) {
        frame = requestAnimationFrame(tick);
    }
}

// Where the cursor last was, to tell which way it was going when it hit.
let pointerX: number | null = null;
function trackPointer(event: PointerEvent) {
    pointerX = event.clientX;
}

/** The cursor ran into the rope: shove it the way the cursor was going. */
function brush(event: PointerEvent) {
    const dx = event.movementX || (pointerX === null ? 0 : event.clientX - pointerX);
    if (!dx || stillMotion) {
        return;
    }
    // Positive turns swing the bottom left, so moving right turns it negative.
    const shove = Math.min(10, 4 + Math.abs(dx) * 0.8);
    velocity = Math.max(-12, Math.min(12, velocity - Math.sign(dx) * shove));
    swing();
}

onMounted(() => {
    drawRope();
    drawNote();
    angle = startAngle;
    swing();
    window.addEventListener('pointermove', trackPointer, { passive: true });
});

onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', trackPointer);
});
</script>

<style scoped>
/* Hung from the top right of the window; drops in from above on load. */
.pull-rope {
    position: fixed;
    z-index: 40;
    top: -36px; /* its first 12 art rows are above the window */
    right: 128px; /* room for the note, which hangs off to its right */
    animation: rope-drop 1.1s 0.5s both;
    pointer-events: none;
}

/* Each length of cord turns from its top (the script swings them). */
.rope-seg {
    display: block;
    transform-origin: 16px 0;
}

.rope-pull {
    position: relative;
    display: block;
    width: 33px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    pointer-events: auto;
    filter: drop-shadow(0 4px 0 rgba(0, 0, 0, 0.35));
    transition: transform 0.12s ease-out;
}

.rope-pull:hover .rope-art,
.rope-pull:focus-visible .rope-art {
    filter: brightness(1.15) drop-shadow(0 0 4px rgba(255, 214, 140, 0.55));
}

.rope-pull:focus-visible {
    outline: none;
}

/* Pulled: yanked down, then springs back. */
.rope-pull.is-tugged {
    animation: rope-tug 0.5s ease-out;
}

.rope-art {
    display: block;
    image-rendering: pixelated;
}

/* The note, tied on just above the knot and hanging to one side. */
.rope-note {
    position: absolute;
    top: -6px;
    left: 10px;
    transform: rotate(-5deg);
    transform-origin: 6px 3px;
}

.note-art {
    display: block;
    image-rendering: pixelated;
}

.note-text {
    position: absolute;
    top: 15px;
    left: 15px;
    width: 84px;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: 0.95rem;
    line-height: 0.95;
    text-align: center;
    color: #3a2410;
    white-space: nowrap;
}

@keyframes rope-drop {
    0% {
        transform: translateY(-160px);
        animation-timing-function: cubic-bezier(0.45, 0, 0.8, 0.6);
    }
    65% {
        transform: translateY(10px);
        animation-timing-function: ease-in-out;
    }
    82% {
        transform: translateY(-4px);
        animation-timing-function: ease-in-out;
    }
    100% {
        transform: translateY(0);
    }
}

@keyframes rope-tug {
    0% {
        transform: translateY(0);
    }
    30% {
        transform: translateY(22px);
    }
    60% {
        transform: translateY(-5px);
    }
    100% {
        transform: translateY(0);
    }
}

@media (prefers-reduced-motion: reduce) {
    .pull-rope {
        animation: none;
    }
}
</style>
