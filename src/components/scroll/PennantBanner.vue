<template>
    <div ref="rootEl" class="pennant" :style="{ width: `${wantedPx}px` }">
        <canvas ref="artEl" class="pennant-art" aria-hidden="true" />
        <h1 ref="textEl" class="pennant-text" :title="title">{{ title }}</h1>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { scrollPixelScale } from './scrollArt.js';

/**
 * A royal purple pennant flying from a staff, tapering to a point, for page
 * titles. The staff is bracketed to the side of the window; the pennant grows
 * to fit the title and shrinks (with an ellipsis) when the space runs out.
 */
const props = defineProps<{ title: string }>();

const rootEl = ref<HTMLElement | null>(null);
const artEl = ref<HTMLCanvasElement | null>(null);
const textEl = ref<HTMLElement | null>(null);
const wantedPx = ref(240);

// Art-pixel layout.
const height = 17;
const poleWidth = 4;
const clothTop = 2;
const clothRows = 13;
const point = 20; // length of the taper
const textLeft = 36; // css px from the left edge to the title
const textRight = point * scrollPixelScale + 6; // the title stops where the taper starts

const colors = {
    outline: '#1b0c2e',
    cloth: '#5a2d91',
    clothLight: '#7b48b8',
    clothFold: '#41206b',
    trim: '#d9a441',
    trimLight: '#f2cf6b',
    wood: '#83502a',
    woodLight: '#b0713f',
    woodDark: '#57321b',
    knob: '#e8b84a',
    iron: '#4a4d55',
    ironLight: '#7d828c',
};

let observer: ResizeObserver | null = null;

onMounted(async () => {
    if (textEl.value) {
        try {
            await document.fonts.load(getComputedStyle(textEl.value).font, props.title);
        } catch {
            // Measure with whatever is available.
        }
    }
    measure();
    if (rootEl.value) {
        observer = new ResizeObserver(draw);
        observer.observe(rootEl.value);
    }
});

onBeforeUnmount(() => observer?.disconnect());

watch(() => props.title, async () => {
    await nextTick();
    measure();
});

/** Width the pennant would like: the whole title plus its frame. */
function measure() {
    const text = textEl.value;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!text || !ctx) {
        return;
    }
    const style = getComputedStyle(text);
    ctx.font = style.font;
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    const natural = ctx.measureText(props.title).width + spacing * props.title.length;
    const wanted = natural + textLeft + textRight;
    wantedPx.value = Math.max(150, Math.ceil(wanted / scrollPixelScale) * scrollPixelScale);
    void nextTick(draw);
}

/** Draw at the width the layout actually gave us. */
function draw() {
    const canvas = artEl.value;
    const root = rootEl.value;
    if (!canvas || !root) {
        return;
    }
    const width = Math.max(poleWidth + point + 4, Math.floor(root.clientWidth / scrollPixelScale));
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * scrollPixelScale}px`;
    canvas.style.height = `${height * scrollPixelScale}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    ctx.clearRect(0, 0, width, height);
    const px = (x: number, y: number, color: string, w = 1, h = 1) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    };

    const clothLeft = poleWidth;
    const clothRight = width - 1;
    const taperStart = clothRight - point;
    const clothBottom = clothTop + clothRows - 1;
    const middle = (clothTop + clothBottom) / 2;
    const half = clothRows / 2;

    // Cloth, column by column: full height, then narrowing to the point.
    for (let x = clothLeft; x <= clothRight; x += 1) {
        const along = Math.max(0, x - taperStart) / point;
        // Straight edges from full height down to a one-pixel tip.
        const reach = Math.max(0.5, half * (1 - along));
        const top = Math.min(Math.ceil(middle - reach), Math.round(middle));
        const bottom = Math.max(Math.floor(middle + reach), Math.round(middle));
        for (let y = top; y <= bottom; y += 1) {
            const fromEdge = Math.min(y - top, bottom - y);
            let color = colors.cloth;
            if (fromEdge === 0 || x === clothRight) {
                color = colors.outline;
            } else if (fromEdge === 1) {
                color = y < middle ? colors.trimLight : colors.trim;
            } else {
                // Gentle vertical folds rippling away from the staff.
                const fold = (x - clothLeft) % 14;
                if (fold === 0 || fold === 1) {
                    color = colors.clothFold;
                } else if (fold === 7) {
                    color = colors.clothLight;
                }
            }
            px(x, y, color);
        }
    }
    // Staff: outlined wood, lit on the left, with a gold knob on top.
    px(0, 2, colors.outline, 3, height - 2);
    px(1, 3, colors.wood, 1, height - 4);
    px(1, 3, colors.woodLight, 1, height - 8);
    px(1, height - 2, colors.woodDark);
    px(0, 0, colors.outline, 3, 3);
    px(1, 1, colors.knob);
    // Iron brackets holding the staff to the side of the window.
    for (const y of [4, height - 4]) {
        px(0, y - 1, colors.outline, 3, 3);
        px(0, y, colors.iron, 3, 1);
        px(0, y, colors.ironLight, 1, 1);
    }
    // Cord lashing the cloth to the staff.
    for (const y of [clothTop + 2, middle, clothBottom - 2].map(Math.round)) {
        px(2, y, colors.trimLight);
        px(3, y, colors.trim);
    }
}
</script>

<style scoped>
.pennant {
    position: relative;
    flex: 0 1 auto;
    min-width: 150px;
    max-width: 100%;
    height: 51px;
    filter: drop-shadow(0 4px 0 rgba(0, 0, 0, 0.35));
}

.pennant-art {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
}

.pennant-text {
    position: absolute;
    top: 9px;
    left: 36px;
    right: 66px;
    height: 33px;
    margin: 0;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: 1.75rem;
    font-weight: 400;
    line-height: 33px;
    letter-spacing: 0.03em;
    color: #fbf0cc;
    text-shadow: 3px 3px 0 #22103a;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
