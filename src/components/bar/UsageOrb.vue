<template>
    <div
        class="usage-orb"
        :class="[`is-${side}`, { 'is-unknown': !known, 'is-cracked': cracked }]"
        tabindex="0"
        :aria-label="summary"
        @pointerenter="tipShown = true"
        @pointerleave="tipShown = false"
        @focus="tipShown = true"
        @blur="tipShown = false"
    >
        <svg
            class="orb-art"
            :viewBox="`0 0 ${size} ${size}`"
            :width="size"
            :height="size"
            aria-hidden="true"
        >
            <defs>
                <clipPath :id="`${uid}-globe`">
                    <circle :cx="c" :cy="c" :r="inner" />
                </clipPath>
                <clipPath v-for="(part, index) in parts" :id="`${uid}-part-${index}`" :key="index">
                    <rect :x="part.x" y="0" :width="part.width" :height="size" />
                </clipPath>
                <radialGradient :id="`${uid}-glass`" cx="50%" cy="45%" r="60%">
                    <stop offset="0%" stop-color="#1a1714" />
                    <stop offset="100%" stop-color="#050404" />
                </radialGradient>
                <linearGradient
                    v-for="(part, index) in parts"
                    :id="`${uid}-liquid-${index}`"
                    :key="`g${index}`"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                >
                    <stop offset="0%" :stop-color="part.tone.light" />
                    <stop offset="100%" :stop-color="part.tone.dark" />
                </linearGradient>
                <radialGradient :id="`${uid}-shine`" cx="35%" cy="28%" r="45%">
                    <stop offset="0%" stop-color="rgba(255,255,255,0.55)" />
                    <stop offset="60%" stop-color="rgba(255,255,255,0.06)" />
                    <stop offset="100%" stop-color="rgba(255,255,255,0)" />
                </radialGradient>
                <!--
                    Pixel art: sample the picture every few units and grow each
                    sample into a block, so the glass, liquid and rim are chunky
                    like the rest of the app (the waves still move, in steps).
                -->
                <filter
                    :id="`${uid}-pixelate`"
                    filterUnits="userSpaceOnUse"
                    primitiveUnits="userSpaceOnUse"
                    x="0"
                    y="0"
                    :width="size"
                    :height="size"
                >
                    <feFlood x="1" y="1" width="1" height="1" />
                    <feComposite :width="pixelSize" :height="pixelSize" />
                    <feTile result="grid" />
                    <feComposite in="SourceGraphic" in2="grid" operator="in" />
                    <feMorphology operator="dilate" :radius="(pixelSize - 1) / 2" />
                </filter>
            </defs>

            <g :filter="`url(#${uid}-pixelate)`">
            <!-- The empty glass. -->
            <circle :cx="c" :cy="c" :r="inner" :fill="`url(#${uid}-glass)`" />

            <!-- The liquid: one level per limit, each in its half. -->
            <g :clip-path="`url(#${uid}-globe)`">
                <g
                    v-for="(part, index) in parts"
                    :key="`l${index}`"
                    :clip-path="`url(#${uid}-part-${index})`"
                >
                    <g
                        v-if="part.level !== null"
                        class="liquid"
                        :style="{ transform: `translateY(${levelY(part.level)}px)` }"
                    >
                        <path
                            class="wave"
                            :class="{ 'is-back': true }"
                            :d="wavePath"
                            :fill="part.tone.dark"
                            :style="{ animationDuration: `${7 + index}s` }"
                        />
                        <path
                            class="wave"
                            :d="wavePath"
                            :fill="`url(#${uid}-liquid-${index})`"
                            :style="{ animationDuration: `${4.5 + index * 0.7}s` }"
                        />
                    </g>
                </g>
                <!-- The split between two limits. -->
                <line
                    v-if="parts.length > 1"
                    :x1="c"
                    :y1="c - inner"
                    :x2="c"
                    :y2="c + inner"
                    stroke="rgba(10, 8, 6, 0.85)"
                    stroke-width="2.5"
                />
            </g>

            <!-- Couldn't get usage: the glass is cracked (and empty). -->
            <g v-if="cracked" :clip-path="`url(#${uid}-globe)`" class="cracks">
                <path
                    v-for="(crack, index) in cracks"
                    :key="`cs${index}`"
                    :d="crack"
                    fill="none"
                    stroke="rgba(0, 0, 0, 0.7)"
                    stroke-width="2.2"
                    stroke-linejoin="bevel"
                    transform="translate(0.8 0.8)"
                />
                <path
                    v-for="(crack, index) in cracks"
                    :key="`c${index}`"
                    :d="crack"
                    fill="none"
                    stroke="rgba(214, 228, 236, 0.8)"
                    stroke-width="1.1"
                    stroke-linejoin="bevel"
                />
                <circle :cx="impact.x" :cy="impact.y" r="2.4" fill="rgba(230, 240, 245, 0.85)" />
            </g>

            <!-- Glass shine and the iron rim. -->
            <circle :cx="c" :cy="c" :r="inner" :fill="`url(#${uid}-shine)`" />
            <circle :cx="c" :cy="c" :r="inner + 3" fill="none" stroke="#0b0a09" stroke-width="5" />
            <circle :cx="c" :cy="c" :r="inner + 4.5" fill="none" stroke="#5c5650" stroke-width="2" />
            <circle :cx="c" :cy="c" :r="inner + 7" fill="none" stroke="#24211e" stroke-width="3.5" />
            <path
                :d="rimHighlight"
                fill="none"
                stroke="rgba(214, 200, 176, 0.55)"
                stroke-width="1.6"
                stroke-linecap="round"
            />
            <!-- Rivets. -->
            <circle
                v-for="(rivet, index) in rivets"
                :key="`r${index}`"
                :cx="rivet.x"
                :cy="rivet.y"
                r="2.3"
                fill="#8a8073"
                stroke="#14110f"
                stroke-width="1"
            />
            </g>
        </svg>

        <div class="orb-reading" aria-hidden="true">
            <template v-if="known">
                <span v-for="(part, index) in parts" :key="`t${index}`">
                    {{ part.level === null ? '?' : Math.round(part.level) }}<small>%</small>
                </span>
            </template>
            <span v-else-if="!cracked" class="unknown-mark">?</span>
        </div>

        <!-- Whose orb: a little shield bearing their mark, leaning on the inner edge. -->
        <canvas ref="shieldEl" class="orb-shield" aria-hidden="true" />

        <!--
            The details, on a banner thrust in from the edge of the screen above
            the orb while it's hovered: in its provider's cloth.
        -->
        <Transition :name="`orb-tip-${side}`">
            <div v-if="tipShown" class="orb-tip" role="tooltip">
                <HangingBanner
                    :width="252"
                    :pole="side"
                    :cloth="crest === 'claude' ? claudeCloth : cursorCloth"
                >
                    <strong class="tip-name">{{ name }}</strong>
                    <template v-if="known">
                        <p v-for="meter in usage!.meters" :key="meter.label" class="tip-meter">
                            <span>{{ meter.label }}</span>
                            <span>{{ meter.usedPercent === null ? '?' : `${Math.round(meter.usedPercent)}% used` }}</span>
                            <em v-if="meter.resetsAt">resets {{ resetText(meter.resetsAt) }}</em>
                        </p>
                    </template>
                    <p v-else class="tip-error">{{ usage?.error ?? 'Checking…' }}</p>
                </HangingBanner>
            </div>
        </Transition>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import HangingBanner from '../scroll/HangingBanner.vue';
import { claudeCloth, cursorCloth } from '../scroll/bannerCloth.js';
import type { ProviderUsage } from '../../../electron/Api.js';

const props = defineProps<{
    name: string;
    usage: ProviderUsage | null;
    /** Which end of the bar it sits at (its tooltip opens inwards). */
    side: 'left' | 'right';
    /** Liquid colours, one per limit (light top, dark bottom). */
    tones: Array<{ light: string; dark: string }>;
    /** The mark on its shield. */
    crest: 'claude' | 'cursor';
}>();

const size = 124;
const tipShown = ref(false);
const c = size / 2;
const inner = 50;
const uid = `orb-${Math.random().toString(36).slice(2, 8)}`;
// How big the orb's pixels are (odd, in the orb's units).
const pixelSize = 3;

const known = computed(() => Boolean(props.usage && props.usage.meters.length && !props.usage.error));
/** Asked for usage and couldn't get it: cracked and empty. */
const cracked = computed(() => Boolean(props.usage?.failed));

// The cracks: jagged lines out from a knock on the glass, and a couple of
// rings round it.
const impact = { x: c + 13, y: c - 12 };
const cracks = (() => {
    const lines: string[] = [];
    const spokes = [
        { angle: -150, length: 58, kinks: [[0.35, 9], [0.7, -7]] },
        { angle: -95, length: 34, kinks: [[0.5, -6]] },
        { angle: -30, length: 40, kinks: [[0.45, 7]] },
        { angle: 25, length: 60, kinks: [[0.3, -6], [0.65, 8]] },
        { angle: 100, length: 70, kinks: [[0.25, 7], [0.55, -9], [0.8, 5]] },
        { angle: 165, length: 66, kinks: [[0.4, -8], [0.75, 6]] },
    ];
    for (const spoke of spokes) {
        const rad = (spoke.angle * Math.PI) / 180;
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        let d = `M ${impact.x} ${impact.y}`;
        for (const [along, off] of spoke.kinks as Array<[number, number]>) {
            const t = spoke.length * along;
            d += ` L ${(impact.x + dx * t - dy * off).toFixed(1)} ${(impact.y + dy * t + dx * off).toFixed(1)}`;
        }
        d += ` L ${(impact.x + dx * spoke.length).toFixed(1)} ${(impact.y + dy * spoke.length).toFixed(1)}`;
        lines.push(d);
    }
    // Broken rings: short arcs between neighbouring spokes.
    for (const [r, from, to] of [[11, -140, -40], [11, 40, 150], [24, -100, 20], [26, 110, 170]] as Array<[number, number, number]>) {
        const steps = 4;
        let d = '';
        for (let i = 0; i <= steps; i += 1) {
            const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
            const wobble = i % 2 === 0 ? 0 : 2.5;
            const x = impact.x + Math.cos(a) * (r + wobble);
            const y = impact.y + Math.sin(a) * (r + wobble);
            d += `${i === 0 ? 'M' : ' L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        lines.push(d);
    }
    return lines;
})();

// The shield is drawn as pixel art: its artwork rendered small onto a
// canvas (tilted to lean on the orb), edges snapped hard, then shown at
// twice the size with square pixels, like the rest of the app.
const shieldEl = ref<HTMLCanvasElement | null>(null);
const shieldPixels = { width: 24, height: 26 };
const shieldScale = 2;
// Leans its top in towards the orb.
const shieldTilt = 12;

function shieldArt(crest: 'claude' | 'cursor'): string {
    const outline = 'M 2 2 H 32 V 17 C 32 29 24 35 17 38.5 C 10 35 2 29 2 17 Z';
    const field = crest === 'claude' ? '#efe4cf' : '#1d1d22';
    let mark: string;
    if (crest === 'claude') {
        // Claude's spark: rays of uneven length round a point.
        const rays = Array.from({ length: 8 }, (_, index) => {
            const angle = ((index * 45 + 10) * Math.PI) / 180;
            const length = [11, 8, 10.5, 8.5][index % 4]!;
            return `<line x1="0" y1="0" x2="${(Math.cos(angle) * length).toFixed(2)}" y2="${(Math.sin(angle) * length).toFixed(2)}"/>`;
        }).join('');
        mark = `<g transform="translate(17 18)" stroke="#d97757" stroke-width="2.4" stroke-linecap="square">${rays}</g>`;
    } else {
        // Cursor's cube.
        mark = '<g transform="translate(17 18.5) scale(1.1)">'
            + '<polygon points="0,-10 8.7,-5 0,0 -8.7,-5" fill="#f2f2f2"/>'
            + '<polygon points="-8.7,-5 0,0 0,10 -8.7,5" fill="#a9a9ad"/>'
            + '<polygon points="8.7,-5 8.7,5 0,10 0,0" fill="#5c5c63"/>'
            + '</g>';
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 40" width="34" height="40">`
        + `<path d="${outline}" fill="${field}" stroke="#c9a24a" stroke-width="3.2"/>`
        + mark
        + `<path d="${outline}" fill="none" stroke="#16110b" stroke-width="1.2"/>`
        + '</svg>';
}

function drawShield() {
    const canvas = shieldEl.value;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
        return;
    }
    canvas.width = shieldPixels.width;
    canvas.height = shieldPixels.height;
    canvas.style.width = `${shieldPixels.width * shieldScale}px`;
    canvas.style.height = `${shieldPixels.height * shieldScale}px`;
    const image = new Image();
    image.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(((props.side === 'left' ? -shieldTilt : shieldTilt) * Math.PI) / 180);
        // The artwork is 34×40; at half size it's 17×20 pixels.
        ctx.drawImage(image, -8.5, -10, 17, 20);
        ctx.restore();
        // Hard edges: every pixel is either there or not.
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = pixels.data;
        for (let i = 3; i < data.length; i += 4) {
            data[i] = data[i]! >= 110 ? 255 : 0;
        }
        ctx.putImageData(pixels, 0, 0);
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shieldArt(props.crest))}`;
}

onMounted(drawShield);

/** Each limit's half (or the whole orb), and how full it is (what's left). */
const parts = computed(() => {
    const meters = known.value ? props.usage!.meters.slice(0, 2) : [];
    const count = Math.max(1, meters.length);
    const width = (inner * 2) / count;
    return Array.from({ length: count }, (_, index) => {
        const used = meters[index]?.usedPercent ?? null;
        return {
            x: c - inner + width * index,
            width,
            level: used === null ? null : Math.max(0, Math.min(100, 100 - used)),
            tone: props.tones[index] ?? props.tones[0]!,
        };
    });
});

/** Where the surface sits for a level (0-100). */
function levelY(level: number): number {
    return c + inner - (level / 100) * inner * 2;
}

// A wave twice the orb's width; sliding it by one wavelength loops seamlessly.
const wavePath = (() => {
    const length = 62;
    const amp = 3.2;
    const start = c - inner - length * 2;
    const end = c + inner + length * 2;
    let d = `M ${start} 0`;
    for (let x = start; x <= end; x += 4) {
        d += ` L ${x.toFixed(1)} ${(Math.sin(((x - start) / length) * Math.PI * 2) * amp).toFixed(2)}`;
    }
    return `${d} L ${end} ${size * 2} L ${start} ${size * 2} Z`;
})();

const rimHighlight = (() => {
    const r = inner + 4.5;
    const from = (205 * Math.PI) / 180;
    const to = (290 * Math.PI) / 180;
    return `M ${c + Math.cos(from) * r} ${c + Math.sin(from) * r} A ${r} ${r} 0 0 1 ${c + Math.cos(to) * r} ${c + Math.sin(to) * r}`;
})();

const rivets = [45, 135, 225, 315].map((deg) => {
    const r = inner + 7;
    const a = (deg * Math.PI) / 180;
    return { x: c + Math.cos(a) * r, y: c + Math.sin(a) * r };
});

const summary = computed(() => {
    if (!known.value) {
        return `${props.name} usage: ${props.usage?.error ?? 'checking'}`;
    }
    const meters = props.usage!.meters
        .map((meter) => `${meter.label} ${meter.usedPercent === null ? 'unknown' : `${Math.round(meter.usedPercent)}% used`}`)
        .join(', ');
    return `${props.name} usage: ${meters}`;
});

function resetText(at: number): string {
    const ms = at - Date.now();
    if (ms <= 0) {
        return 'now';
    }
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) {
        return `in ${minutes}m`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
        return `in ${hours}h ${minutes % 60}m`;
    }
    return new Date(at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}
</script>

<style scoped>
.usage-orb {
    position: relative;
    width: 124px;
    height: 124px;
    flex: 0 0 auto;
    outline: none;
}

.orb-art {
    display: block;
    filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.6));
}

.wave {
    animation: orb-slosh linear infinite;
}

.wave.is-back {
    opacity: 0.55;
    animation-direction: reverse;
}

.liquid {
    transition: transform 1.2s ease;
}

@keyframes orb-slosh {
    from {
        transform: translateX(0);
    }
    to {
        transform: translateX(62px);
    }
}

.orb-reading {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    font-family: 'VT323', monospace;
    font-size: 1.45rem;
    color: #f4ead8;
    text-shadow: 0 1px 2px #000, 0 0 6px rgba(0, 0, 0, 0.9);
    pointer-events: none;
}

.orb-reading small {
    font-size: 0.8rem;
}

.unknown-mark {
    color: rgba(230, 220, 200, 0.4);
    font-size: 2rem;
}

.orb-tip {
    position: absolute;
    bottom: calc(100% + 4px);
    z-index: 5;
    pointer-events: none;
}

/* Its pole at the screen's edge (the orbs sit 18px in from it). */
.usage-orb.is-left .orb-tip {
    left: -18px;
}

.usage-orb.is-right .orb-tip {
    right: -18px;
}

/*
 * Coming: the pole is thrust in from off the edge, then the cloth unrolls
 * out from it in chunky steps. Going: it rolls back to the pole, which is
 * pulled away off the edge. (The pole is 15px across with its ropes.)
 */
.orb-tip-left-enter-active {
    animation: orb-tip-in-left 0.34s both;
}

.orb-tip-left-leave-active {
    animation: orb-tip-out-left 0.32s both;
}

.orb-tip-right-enter-active {
    animation: orb-tip-in-right 0.34s both;
}

.orb-tip-right-leave-active {
    animation: orb-tip-out-right 0.32s both;
}

@keyframes orb-tip-in-left {
    0% {
        clip-path: inset(0 calc(100% - 15px) 0 0);
        transform: translateX(-16px);
        animation-timing-function: ease-out;
    }
    30% {
        clip-path: inset(0 calc(100% - 15px) 0 0);
        transform: translateX(0);
        animation-timing-function: steps(8, end);
    }
    100% {
        clip-path: inset(0 0 0 0);
        transform: translateX(0);
    }
}

@keyframes orb-tip-out-left {
    0% {
        clip-path: inset(0 0 0 0);
        transform: translateX(0);
        animation-timing-function: steps(8, end);
    }
    70% {
        clip-path: inset(0 calc(100% - 15px) 0 0);
        transform: translateX(0);
        animation-timing-function: ease-in;
    }
    100% {
        clip-path: inset(0 calc(100% - 15px) 0 0);
        transform: translateX(-16px);
    }
}

@keyframes orb-tip-in-right {
    0% {
        clip-path: inset(0 0 0 calc(100% - 15px));
        transform: translateX(16px);
        animation-timing-function: ease-out;
    }
    30% {
        clip-path: inset(0 0 0 calc(100% - 15px));
        transform: translateX(0);
        animation-timing-function: steps(8, end);
    }
    100% {
        clip-path: inset(0 0 0 0);
        transform: translateX(0);
    }
}

@keyframes orb-tip-out-right {
    0% {
        clip-path: inset(0 0 0 0);
        transform: translateX(0);
        animation-timing-function: steps(8, end);
    }
    70% {
        clip-path: inset(0 0 0 calc(100% - 15px));
        transform: translateX(0);
        animation-timing-function: ease-in;
    }
    100% {
        clip-path: inset(0 0 0 calc(100% - 15px));
        transform: translateX(16px);
    }
}

.tip-name {
    display: block;
    margin-bottom: 2px;
    font-weight: 400;
    font-size: 1.35rem;
    color: #f2cf6b;
}

.usage-orb.is-right .tip-name {
    color: #e3ebf5;
}

.tip-meter {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0 8px;
    margin: 3px 0 0;
}

.tip-meter em {
    grid-column: 1 / -1;
    color: rgba(251, 240, 204, 0.72);
    font-style: normal;
    font-size: 0.95rem;
}

.tip-error {
    margin: 2px 0 0;
    color: #f3d9c4;
}

/* Whose orb: the shield leans on the rim's inner lower edge (towards the bar's middle). */
.orb-shield {
    position: absolute;
    bottom: -6px;
    image-rendering: pixelated;
    filter: drop-shadow(2px 2px 0 rgba(0, 0, 0, 0.55));
    pointer-events: none;
}

.usage-orb.is-left .orb-shield {
    right: -10px;
}

.usage-orb.is-right .orb-shield {
    left: -10px;
}

.usage-orb.is-unknown .orb-art {
    filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.6)) saturate(0.6);
}
</style>
