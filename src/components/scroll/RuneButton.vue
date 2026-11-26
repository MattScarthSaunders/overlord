<template>
    <button
        type="button"
        class="rune-button"
        :class="`is-${icon}`"
        :title="label"
        :aria-label="label"
    >
        <canvas ref="stoneEl" class="layer" aria-hidden="true" />
        <canvas ref="runeEl" class="layer rune" aria-hidden="true" />
    </button>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { scrollPixelScale } from './scrollArt.js';

/**
 * A carved stone tile with a glowing rune: pixel art at the scroll's 3×
 * scale. The stone and the rune are separate layers so only the rune glows.
 */
const props = defineProps<{
    icon: 'close' | 'stop' | 'open';
    label: string;
}>();

const size = 14;
const stoneEl = ref<HTMLCanvasElement | null>(null);
const runeEl = ref<HTMLCanvasElement | null>(null);

// Rune shapes, centred on the tile. '#' is lit.
const runes: Record<typeof props.icon, string[]> = {
    close: [
        '#......#',
        '##....##',
        '.##..##.',
        '..####..',
        '..####..',
        '.##..##.',
        '##....##',
        '#......#',
    ],
    stop: [
        '#######',
        '#.....#',
        '#.###.#',
        '#.###.#',
        '#.###.#',
        '#.....#',
        '#######',
    ],
    open: [
        '.....####',
        '.......##',
        '......#.#',
        '####.#..#',
        '#...#....',
        '#......#.',
        '#......#.',
        '#......#.',
        '########.',
    ],
};

const stone = {
    outline: '#16181b',
    light: '#a4aab0',
    base: '#757b82',
    mid: '#646a71',
    dark: '#474c53',
    groove: '#2a2e33',
    speck: '#8a9097',
};
const glow = '#9dfff0';

function hash(x: number, y: number, seed: number): number {
    let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
}

function prepare(canvas: HTMLCanvasElement) {
    canvas.width = size;
    canvas.height = size;
    canvas.style.width = `${size * scrollPixelScale}px`;
    canvas.style.height = `${size * scrollPixelScale}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return null;
    }
    ctx.clearRect(0, 0, size, size);
    return (x: number, y: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
    };
}

onMounted(() => {
    if (!stoneEl.value || !runeEl.value) {
        return;
    }
    const seed = props.icon.length * 7 + props.icon.charCodeAt(0);
    const plotStone = prepare(stoneEl.value);
    const plotRune = prepare(runeEl.value);
    if (!plotStone || !plotRune) {
        return;
    }
    // Stone block: chipped corners, bevel lit from the top left, speckles.
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const corner = (x === 0 || x === size - 1) && (y === 0 || y === size - 1);
            if (corner) {
                continue;
            }
            const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
            let color = stone.base;
            if (edge) {
                color = stone.outline;
            } else if (x === 1 || y === 1) {
                color = stone.light;
            } else if (x === size - 2 || y === size - 2) {
                color = stone.dark;
            } else {
                const noise = hash(x, y, seed);
                color = noise < 0.12 ? stone.mid : noise > 0.9 ? stone.speck : stone.base;
            }
            plotStone(x, y, color);
        }
    }
    // A hairline crack from one edge.
    let crackX = 2 + Math.floor(hash(1, 1, seed) * 3);
    for (let y = size - 3; y > size - 7; y -= 1) {
        plotStone(crackX, y, stone.groove);
        crackX += hash(crackX, y, seed) < 0.5 ? 1 : 0;
    }
    // Carve the rune: a dark groove in the stone, lit pixels on top.
    const shape = runes[props.icon];
    const top = Math.floor((size - shape.length) / 2);
    const left = Math.floor((size - shape[0]!.length) / 2);
    shape.forEach((line, row) => {
        [...line].forEach((cell, column) => {
            if (cell !== '#') {
                return;
            }
            plotStone(left + column + 1, top + row + 1, stone.groove);
            plotRune(left + column, top + row, glow);
        });
    });
});
</script>

<style scoped>
.rune-button {
    position: relative;
    width: 42px;
    height: 42px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.45));
}

.layer {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
}

.rune {
    animation: rune-pulse 2.8s ease-in-out infinite;
}

.is-stop .rune {
    animation-delay: -0.9s;
}

.is-open .rune {
    animation-delay: -1.8s;
}

.rune-button:hover .rune,
.rune-button:focus-visible .rune {
    animation: none;
    filter:
        drop-shadow(0 0 2px #dffff9)
        drop-shadow(0 0 6px rgba(120, 255, 230, 0.95))
        drop-shadow(0 0 12px rgba(80, 230, 210, 0.7));
}

.rune-button:active {
    transform: translateY(3px);
    filter: drop-shadow(0 0 0 rgba(0, 0, 0, 0));
}

.rune-button:focus-visible {
    outline: none;
}

@keyframes rune-pulse {
    0%,
    100% {
        opacity: 0.82;
        filter:
            drop-shadow(0 0 1px rgba(200, 255, 245, 0.8))
            drop-shadow(0 0 4px rgba(110, 250, 225, 0.55));
    }

    50% {
        opacity: 1;
        filter:
            drop-shadow(0 0 2px rgba(220, 255, 250, 0.95))
            drop-shadow(0 0 8px rgba(110, 250, 225, 0.8));
    }
}
</style>
