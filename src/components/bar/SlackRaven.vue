<template>
    <button
        type="button"
        class="slack-raven"
        :class="{ 'is-asleep': asleep }"
        :aria-label="label"
        :title="label"
        @click="emit('open')"
    >
        <canvas ref="birdEl" class="bird" :class="{ 'is-hopping': hopping }" aria-hidden="true" @animationend="hopping = false" />
        <span class="tallies" aria-hidden="true">
            <span v-if="state.health === 'trouble'" class="tally is-trouble">!</span>
            <span v-if="counts.needsYou" class="tally is-amber">{{ counts.needsYou }}</span>
            <span v-if="counts.working" class="tally">{{ counts.working }}</span>
        </span>
    </button>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { SlackWatchState } from '../../../electron/Api.js';
import { ravenCounts } from '../../../electron/slack/ravenCounts.js';

/**
 * A raven perched on the left orb, for Slack: how many conversations have work on the go,
 * and in amber how many need the user. It sleeps while the watcher's off, and
 * hops when a number goes up.
 */
const props = defineProps<{ state: SlackWatchState }>();
const emit = defineEmits<{ open: [] }>();

const birdEl = ref<HTMLCanvasElement | null>(null);
const hopping = ref(false);

const counts = computed(() => ravenCounts(props.state));
const asleep = computed(() => props.state.health === 'off');
const label = computed(() => {
    const { working, needsYou } = counts.value;
    const parts = [
        props.state.health === 'trouble' ? 'not watching' : '',
        needsYou ? `${needsYou} ${needsYou === 1 ? 'needs' : 'need'} you` : '',
        working ? `${working} would be in progress` : '',
    ].filter(Boolean);
    return `Slack: ${parts.join(', ') || (asleep.value ? 'off' : 'nothing on')}`;
});

const scale = 3;
const inks: Record<string, string> = {
    o: '#0b0d15', k: '#262c42', b: '#3d4768', h: '#6675a3', g: '#6d6f78', G: '#a2a5ad', e: '#ffd36b', l: '#5b5248',
};
const raven = [
    '...........ooooo....',
    '..........obbbbko...',
    '.........obbkkkko...',
    '.........okkkkekoGGo',
    '.........okkkkkkgggg',
    '........obkkkkkoooo.',
    '......oobkkkkkko....',
    '.....obbbbkkkkko....',
    '....obbhhhbkkkko....',
    '...obbhhhhbkkkko....',
    '..obbkhhhbbkkko.....',
    '.obkkkkbbbkkko......',
    'obkkookkkkkoo.......',
    'okoo..oollol........',
    'oo.....l..l.........',
    '......ll.ll.........',
];

function plotter(canvas: HTMLCanvasElement | null, width: number, height: number) {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
        return null;
    }
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * scale}px`;
    canvas.style.height = `${height * scale}px`;
    return (x: number, y: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
    };
}

let blinking = false;

function drawBird() {
    const plot = plotter(birdEl.value, raven[0]!.length, raven.length);
    const shut = asleep.value || blinking;
    raven.forEach((row, y) => [...row].forEach((cell, x) => {
        const ink = inks[cell === 'e' && shut ? 'o' : cell];
        if (ink) {
            plot?.(x, y, ink);
        }
    }));
}

let blinkTimer = 0;

function blinkLater() {
    blinkTimer = window.setTimeout(() => {
        blinking = true;
        drawBird();
        blinkTimer = window.setTimeout(() => {
            blinking = false;
            drawBird();
            blinkLater();
        }, 140);
    }, 2500 + Math.random() * 5000);
}

onMounted(() => {
    drawBird();
    blinkLater();
});
onBeforeUnmount(() => window.clearTimeout(blinkTimer));
watch(asleep, drawBird);
watch(counts, (now, before) => {
    if (now.working > before.working || now.needsYou > before.needsYou) {
        hopping.value = true;
    }
});
</script>

<style scoped>
.slack-raven {
    position: relative;
    display: block;
    width: 60px;
    height: 48px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
}

.bird {
    position: absolute;
    left: 0;
    bottom: 0;
    image-rendering: pixelated;
}

.slack-raven:hover .bird,
.slack-raven:focus-visible .bird {
    filter: brightness(1.35);
}

.slack-raven:focus-visible {
    outline: none;
}

.is-asleep .bird {
    filter: brightness(0.75) saturate(0.6);
}

.tallies {
    position: absolute;
    left: 60px;
    bottom: 3px;
    display: flex;
    gap: 3px;
}

.tally {
    min-width: 24px;
    padding: 0 6px;
    border: 3px solid #1f140b;
    background: #e8d6a8;
    color: #3b2412;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: 1.2rem;
    line-height: 21px;
    text-align: center;
}

.tally.is-amber {
    background: #f5a623;
    color: #2a1602;
}

.tally.is-trouble {
    background: #a8321f;
    color: #fff1dc;
}

.is-hopping {
    animation: raven-hop 0.5s steps(6, end) 2;
}

@keyframes raven-hop {
    50% {
        transform: translateY(-12px);
    }
}

@media (prefers-reduced-motion: reduce) {
    .is-hopping {
        animation: none;
    }
}
</style>
