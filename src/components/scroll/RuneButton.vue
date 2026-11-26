<template>
    <button
        type="button"
        class="rune-button"
        :class="[`is-${tone}`, `is-${size}`, { 'is-soft-glow': softGlowRunes.has(icon) }]"
        :title="nativeTooltip ? label : undefined"
        :aria-label="label"
        :style="{ '--pulse-delay': `${pulseDelay}s` }"
    >
        <canvas ref="stoneEl" class="layer" aria-hidden="true" />
        <canvas ref="runeEl" class="layer rune" aria-hidden="true" />
    </button>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from 'vue';
import { type RuneIcon, runeGlyphs, runeInks, softGlowRunes } from './runes.js';

/**
 * A carved stone tile with a glowing rune, in chunky pixel art. The stone and
 * the rune are separate layers so only the rune glows. `gold` marks a
 * primary action; `small` is for tight spots like panel corners.
 */
const props = withDefaults(defineProps<{
    icon: RuneIcon;
    label: string;
    tone?: 'cyan' | 'gold';
    size?: 'normal' | 'small';
}>(), {
    tone: 'cyan',
    size: 'normal',
});

const tiles = 14;
// Somewhere that names its runes itself (the bottom bar's banner) turns off
// the browser's tooltip.
const nativeTooltip = inject('runeNativeTooltip', true);

const stoneEl = ref<HTMLCanvasElement | null>(null);
const runeEl = ref<HTMLCanvasElement | null>(null);

const stone = {
    outline: '#16181b',
    light: '#a4aab0',
    base: '#757b82',
    mid: '#646a71',
    dark: '#474c53',
    groove: '#2a2e33',
    speck: '#8a9097',
};
const glyphColors = { cyan: '#9dfff0', gold: '#ffd36b' };

const seed = computed(() => [...props.icon].reduce((sum, ch) => sum * 31 + ch.charCodeAt(0), 7) & 0xffff);
// Stones pulse out of step with each other.
const pulseDelay = computed(() => -((seed.value % 28) / 10));

function hash(x: number, y: number, salt: number): number {
    let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
}

function prepare(canvas: HTMLCanvasElement) {
    canvas.width = tiles;
    canvas.height = tiles;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return null;
    }
    ctx.clearRect(0, 0, tiles, tiles);
    return (x: number, y: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
    };
}

function draw() {
    if (!stoneEl.value || !runeEl.value) {
        return;
    }
    const plotStone = prepare(stoneEl.value);
    const plotRune = prepare(runeEl.value);
    if (!plotStone || !plotRune) {
        return;
    }
    const salt = seed.value;
    // Stone block: chipped corners, bevel lit from the top left, speckles.
    for (let y = 0; y < tiles; y += 1) {
        for (let x = 0; x < tiles; x += 1) {
            const corner = (x === 0 || x === tiles - 1) && (y === 0 || y === tiles - 1);
            if (corner) {
                continue;
            }
            const edge = x === 0 || y === 0 || x === tiles - 1 || y === tiles - 1;
            let color = stone.base;
            if (edge) {
                color = stone.outline;
            } else if (x === 1 || y === 1) {
                color = stone.light;
            } else if (x === tiles - 2 || y === tiles - 2) {
                color = stone.dark;
            } else {
                const noise = hash(x, y, salt);
                color = noise < 0.12 ? stone.mid : noise > 0.9 ? stone.speck : stone.base;
            }
            plotStone(x, y, color);
        }
    }
    // A hairline crack from the bottom edge.
    let crackX = 2 + Math.floor(hash(1, 1, salt) * 3);
    for (let y = tiles - 3; y > tiles - 7; y -= 1) {
        plotStone(crackX, y, stone.groove);
        crackX += hash(crackX, y, salt) < 0.5 ? 1 : 0;
    }
    // Carve the rune: a dark groove in the stone, lit pixels on top.
    const shape = runeGlyphs[props.icon];
    const top = Math.floor((tiles - shape.length) / 2);
    const left = Math.floor((tiles - shape[0]!.length) / 2);
    const lit = glyphColors[props.tone];
    shape.forEach((line, row) => {
        [...line].forEach((cell, column) => {
            const ink = cell === '#' ? lit : runeInks[cell];
            if (!ink) {
                return;
            }
            plotStone(left + column + 1, top + row + 1, stone.groove);
            plotRune(left + column, top + row, ink);
        });
    });
}

onMounted(draw);
watch(() => [props.icon, props.tone], draw);
</script>

<style scoped>
.rune-button {
    --glow-core: rgba(200, 255, 245, 0.8);
    --glow: rgba(110, 250, 225, 0.55);
    --glow-strong: rgba(110, 250, 225, 0.8);
    --glow-hot: #dffff9;
    --glow-wide: rgba(80, 230, 210, 0.7);
    --stone-size: 42px;
    position: relative;
    flex: 0 0 auto;
    width: var(--stone-size);
    height: var(--stone-size);
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.45));
}

.rune-button.is-gold {
    --glow-core: rgba(255, 240, 200, 0.85);
    --glow: rgba(255, 196, 80, 0.55);
    --glow-strong: rgba(255, 196, 80, 0.85);
    --glow-hot: #fff6dc;
    --glow-wide: rgba(240, 160, 50, 0.7);
}

/* A softer glow, for runes whose colours carry them. */
.rune-button.is-soft-glow {
    --glow-core: rgba(200, 255, 245, 0.35);
    --glow: rgba(110, 250, 225, 0.18);
    --glow-strong: rgba(110, 250, 225, 0.32);
    --glow-hot: rgba(223, 255, 249, 0.55);
    --glow-wide: rgba(80, 230, 210, 0.28);
}

.rune-button.is-small {
    --stone-size: 28px;
}

.layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
}

.rune {
    animation: rune-pulse 2.8s ease-in-out infinite;
    animation-delay: var(--pulse-delay);
}

.rune-button:hover:not(:disabled) .rune,
.rune-button:focus-visible .rune {
    animation: none;
    filter:
        drop-shadow(0 0 2px var(--glow-hot))
        drop-shadow(0 0 6px var(--glow-strong))
        drop-shadow(0 0 12px var(--glow-wide));
}

.rune-button:active:not(:disabled) {
    transform: translateY(3px);
    filter: none;
}

.rune-button:focus-visible {
    outline: none;
}

/* A spent rune: dull stone, unlit carving. */
.rune-button:disabled {
    cursor: default;
}

.rune-button:disabled .layer {
    filter: grayscale(1) brightness(0.6);
}

.rune-button:disabled .rune {
    animation: none;
    opacity: 0.35;
}

@keyframes rune-pulse {
    0%,
    100% {
        opacity: 0.82;
        filter:
            drop-shadow(0 0 1px var(--glow-core))
            drop-shadow(0 0 4px var(--glow));
    }

    50% {
        opacity: 1;
        filter:
            drop-shadow(0 0 2px var(--glow-core))
            drop-shadow(0 0 8px var(--glow-strong));
    }
}
</style>
