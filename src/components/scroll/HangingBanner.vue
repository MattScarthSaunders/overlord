<template>
    <div
        ref="rootEl"
        class="hanging-banner"
        :class="`pole-${pole}`"
        :style="{ width: `${width}px` }"
    >
        <canvas ref="artEl" class="banner-art" aria-hidden="true" />
        <div ref="bodyEl" class="banner-body" :style="{ padding: bodyPadding }">
            <slot />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { type BannerCloth, redCloth } from './bannerCloth.js';
import { scrollPixelScale } from './scrollArt.js';

/**
 * A pixel-art cloth banner on a wooden pole, as big as what's written on
 * it, its far end cut into a swallowtail. The pole runs along the top (the
 * cloth hangs down) or stands at one side (the cloth reaches out from it,
 * like a flag thrust in from the edge of the screen).
 */
const props = withDefaults(defineProps<{
    /** Width in css px, pole included (snapped to the art's pixels). */
    width?: number;
    pole?: 'top' | 'left' | 'right';
    cloth?: BannerCloth;
}>(), {
    width: 240,
    pole: 'top',
    cloth: () => redCloth,
});

const rootEl = ref<HTMLElement | null>(null);
const artEl = ref<HTMLCanvasElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

// Art-pixel layout.
const poleThickness = 4;
const finial = 3; // pole overhang past the cloth at each end
const tailDepth = 11; // how far the swallowtail cuts into the cloth
const tailPad = 2; // art pixels between the words and the tail

const wood = {
    outline: '#2a1208',
    wood: '#83502a',
    woodLight: '#b0713f',
    woodDark: '#57321b',
    rope: '#c9a56a',
};

/** Room round the words: clear of the pole, the trim and the tail. */
const bodyPadding = computed(() => {
    const s = scrollPixelScale;
    const pole = (poleThickness + 2) * s;
    const tail = (tailDepth + tailPad) * s;
    if (props.pole === 'top') {
        return `${pole}px ${7 * s}px 0`;
    }
    const across = (finial + 3) * s;
    return props.pole === 'left'
        ? `${across}px ${tail}px ${across}px ${pole + 2 * s}px`
        : `${across}px ${pole + 2 * s}px ${across}px ${tail}px`;
});

onMounted(() => {
    observer = new ResizeObserver(draw);
    if (bodyEl.value) {
        observer.observe(bodyEl.value);
    }
    draw();
});

onBeforeUnmount(() => {
    observer?.disconnect();
});

watch(() => [props.pole, props.cloth, props.width], draw);

function draw() {
    const canvas = artEl.value;
    const body = bodyEl.value;
    const root = rootEl.value;
    if (!canvas || !body || !root) {
        return;
    }
    const s = scrollPixelScale;
    const width = Math.round(props.width / s);
    // Top pole: the words plus the tail below them. Side pole: just the
    // words (their padding already clears the pole's ends).
    const height = props.pole === 'top'
        ? poleThickness + Math.ceil(body.offsetHeight / s) + tailPad + tailDepth
        : Math.ceil(body.offsetHeight / s);
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * s}px`;
    canvas.style.height = `${height * s}px`;
    root.style.height = `${height * s}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    ctx.clearRect(0, 0, width, height);

    // Drawn in (along, across): along runs away from the pole, across runs
    // along it; then turned to however the pole stands.
    const side = props.pole !== 'top';
    const alongLength = side ? width : height;
    const acrossLength = side ? height : width;
    const plot = (along: number, across: number, color: string) => {
        const x = props.pole === 'top' ? across : props.pole === 'left' ? along : width - 1 - along;
        const y = props.pole === 'top' ? along : across;
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
    };

    // Which pixels are cloth: a sheet off the pole, its far end cut into a
    // swallowtail (a V into the middle of the far edge).
    const start = poleThickness - 1;
    const end = alongLength - 1;
    const near = finial;
    const far = acrossLength - finial - 1;
    const middle = (near + far) / 2;
    const half = (far - near) / 2;
    const isCloth = (along: number, across: number) => {
        if (across < near || across > far || along < start || along > end) {
            return false;
        }
        const into = along - (end - tailDepth);
        return into <= 0 || Math.abs(across - middle) >= (into / tailDepth) * half;
    };
    const edgeDistance = (along: number, across: number) => {
        for (let d = 0; d < 3; d += 1) {
            if (!isCloth(along, across - d - 1) || !isCloth(along, across + d + 1) || !isCloth(along + d + 1, across)) {
                return d;
            }
        }
        return 3;
    };
    const c = props.cloth;
    for (let along = start; along <= end; along += 1) {
        for (let across = near; across <= far; across += 1) {
            if (!isCloth(along, across)) {
                continue;
            }
            const edge = edgeDistance(along, across);
            let color = c.cloth;
            if (edge === 0) {
                color = wood.outline;
            } else if (along === start + 1) {
                color = c.trimLight;
            } else if (edge === 1) {
                color = c.trim;
            } else if (c.weave === 'folds') {
                // Soft folds running away from the pole.
                const fold = (across - near) % 12;
                color = fold === 0 || fold === 1 ? c.clothFold : fold === 6 ? c.clothLight : c.cloth;
            } else if (c.weave === 'twill') {
                // A diagonal twill: slanting lines of light and shade.
                const line = (along + across) % 5;
                color = line === 0 ? c.clothLight : line === 2 ? c.clothFold : c.cloth;
            } else {
                // A fine grid weave, lighter where the threads cross.
                const a = (along - start) % 4 === 0;
                const b = (across - near) % 4 === 0;
                color = a && b ? c.clothLight : a || b ? c.clothFold : c.cloth;
            }
            plot(along, across, color);
        }
    }
    // Ropes tying the cloth to the pole.
    for (const across of [near + 3, far - 3]) {
        plot(start, across, wood.rope);
        plot(start + 1, across, wood.rope);
    }
    // The pole, with round finials at its ends.
    const grain = [wood.outline, wood.woodLight, wood.woodDark, wood.outline];
    for (let across = 1; across < acrossLength - 1; across += 1) {
        grain.forEach((color, along) => plot(along, across, color));
    }
    for (const at of [0, acrossLength - 3]) {
        for (let along = 0; along < 4; along += 1) {
            for (let across = at; across < at + 3; across += 1) {
                const inner = along >= 1 && along <= 2 && across === at + 1;
                const lit = along === 1 && across === at + 1;
                plot(along, across, lit ? wood.woodLight : inner ? wood.wood : wood.outline);
            }
        }
    }
}
</script>

<style scoped>
.hanging-banner {
    position: relative;
    filter: drop-shadow(0 4px 0 rgba(0, 0, 0, 0.35));
}

.banner-art {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
}

/* The words, on the cloth clear of the pole, trim and tail. */
.banner-body {
    position: relative;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: 1.15rem;
    line-height: 1.15;
    color: #fbf0cc;
    text-shadow: 2px 2px 0 rgba(20, 8, 4, 0.85);
}
</style>
