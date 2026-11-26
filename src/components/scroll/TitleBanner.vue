<template>
    <div class="title-banner" :style="{ width: `${widthPx}px` }">
        <canvas ref="artEl" class="banner-art" aria-hidden="true" />
        <strong ref="textEl" class="banner-text" :title="title">{{ title }}</strong>
    </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { scrollPixelScale } from './scrollArt.js';

/**
 * A pixel-art cloth banner hanging from a wooden pole, with swallowtail ends,
 * sized to fit the title (up to `maxWidth`).
 */
const props = defineProps<{
    title: string;
    maxWidth: number;
}>();

const artEl = ref<HTMLCanvasElement | null>(null);
const textEl = ref<HTMLElement | null>(null);
const widthPx = ref(240);

// Art-pixel layout.
const poleRows = 3;
const clothRows = 13;
const tail = 5; // depth of the swallowtail notch at each end
const finial = 3; // pole overhang past the cloth on each side
const textPadding = 42; // css px either side of the title

const colors = {
    outline: '#2a1208',
    wood: '#83502a',
    woodLight: '#b0713f',
    woodDark: '#57321b',
    rope: '#c9a56a',
    cloth: '#8c2a1a',
    clothLight: '#a8402a',
    clothFold: '#6e1f13',
    trim: '#d9a441',
    trimLight: '#f2cf6b',
};

onMounted(async () => {
    // Measure with the pixel font, not a fallback: load the title's exact
    // font first (fonts.ready doesn't wait for fonts nothing has used yet).
    if (textEl.value) {
        try {
            await document.fonts.load(getComputedStyle(textEl.value).font, props.title);
        } catch {
            // Measure with whatever is available.
        }
    }
    layout();
});

watch(() => [props.title, props.maxWidth], async () => {
    await nextTick();
    layout();
});

/** Fit the banner to the title, then draw it. */
function layout() {
    const text = textEl.value;
    if (!text) {
        return;
    }
    // Measure the title's natural width in its own font and spacing.
    const style = getComputedStyle(text);
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) {
        return;
    }
    measure.font = style.font;
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    const natural = measure.measureText(props.title).width + spacing * props.title.length;
    const wanted = natural + textPadding * 2 + (tail + finial) * 2 * scrollPixelScale;
    const snapped = Math.ceil(Math.min(wanted, props.maxWidth) / scrollPixelScale) * scrollPixelScale;
    widthPx.value = Math.max(150, snapped);
    void nextTick(draw);
}

function draw() {
    const canvas = artEl.value;
    if (!canvas) {
        return;
    }
    const width = Math.round(widthPx.value / scrollPixelScale);
    const height = poleRows + clothRows + 1;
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

    const clothLeft = finial;
    const clothRight = width - finial - 1;
    const clothTop = poleRows - 1;
    const clothBottom = clothTop + clothRows - 1;
    const middle = (clothTop + clothBottom) / 2;

    // Cloth, row by row: the ends are cut into a swallowtail.
    for (let y = clothTop; y <= clothBottom; y += 1) {
        const notch = Math.max(0, Math.round(tail - Math.abs(y - middle) * (tail / (middle - clothTop))));
        const left = clothLeft + notch;
        const right = clothRight - notch;
        for (let x = left; x <= right; x += 1) {
            const fromEdge = Math.min(x - left, right - x);
            let color = colors.cloth;
            if (fromEdge === 0 || y === clothBottom) {
                color = colors.outline;
            } else if (fromEdge === 1 || y === clothBottom - 1 || y === clothTop + 1) {
                color = y === clothTop + 1 ? colors.trimLight : colors.trim;
            } else {
                // Soft vertical folds hanging from the pole.
                const fold = (x - clothLeft) % 12;
                if (fold === 0 || fold === 1) {
                    color = colors.clothFold;
                } else if (fold === 6) {
                    color = colors.clothLight;
                }
            }
            px(x, y, color);
        }
    }
    // Ropes tying the cloth to the pole.
    for (const x of [clothLeft + tail + 2, clothRight - tail - 2]) {
        px(x, clothTop, colors.rope);
        px(x, clothTop + 1, colors.rope);
    }
    // Pole with round finials.
    px(1, 0, colors.outline, width - 2, 1);
    px(1, 1, colors.woodLight, width - 2, 1);
    px(1, 2, colors.woodDark, width - 2, 1);
    px(1, 3, colors.outline, width - 2, 1);
    for (const x of [0, width - 3]) {
        px(x, 0, colors.outline, 3, 4);
        px(x + 1, 1, colors.wood, 1, 2);
        px(x + 1, 1, colors.woodLight, 1, 1);
    }
}
</script>

<style scoped>
.title-banner {
    position: relative;
    height: 51px;
    filter: drop-shadow(0 4px 0 rgba(0, 0, 0, 0.35));
}

.banner-art {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
}

.banner-text {
    position: absolute;
    top: 12px;
    left: 42px;
    right: 42px;
    height: 30px;
    display: block;
    text-align: center;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: 1.6rem;
    font-weight: 400;
    line-height: 30px;
    letter-spacing: 0.03em;
    color: #fbf0cc;
    text-shadow: 3px 3px 0 #3b1208;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
