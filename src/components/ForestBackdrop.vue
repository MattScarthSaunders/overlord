<template>
    <div
        ref="rootEl"
        class="forest-backdrop"
        :class="fireMode ? `has-fire fire-${fireMode}` : ''"
        aria-hidden="true"
    >
        <div
            class="forest-layer is-far"
            :style="layerStyle(layer4, 0.2)"
        />
        <div
            class="forest-layer is-mid"
            :style="layerStyle(layer3, 0.45)"
        />
        <div
            class="forest-layer is-near"
            :style="layerStyle(layer2, 0.7)"
        />
        <div
            class="forest-layer is-ground"
            :style="layerStyle(layer1, 1)"
        />
        <template v-if="fireMode">
            <!-- Thread view: we've walked up to the workspace's campfire. -->
            <div class="fire-vignette" />
            <div
                class="fire-light"
                :style="lightStyle"
            />
            <div
                ref="fireEl"
                class="backdrop-fire"
                :style="fireStyle"
            />
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import layer1 from '../assets/forestBackground/1.png';
import layer2 from '../assets/forestBackground/2.png';
import layer3 from '../assets/forestBackground/3.png';
import layer4 from '../assets/forestBackground/4.png';
import {
    campfireLargeSheet,
    type CampfireClipId,
    type SpriteClip,
} from '../assets/campfire/CampfireSheet.js';
import { backdropFireScale, onBackdropFire } from '../forest/backdropFire.js';
import { onParallaxScroll } from '../forest/parallaxScroll.js';

// The fire sits back from the goblin row (their feet are ~52px off the bottom).
const fireBaseFromBottomPx = 96;
// Slightly slower than the goblin row, so it reads as further back.
const fireParallax = 0.85;
// Rows of empty pixels under the stone ring in the large sheet.
const fireSheetFootRows = 4;
// Art rows from the stones up to the middle of a roaring fire (where the light comes from).
const fireLightRows = 52;

const rootEl = ref<HTMLElement | null>(null);
const fireEl = ref<HTMLElement | null>(null);
const scrollX = ref(0);
const fireMode = ref<CampfireClipId | null>(null);
const fireScale = ref(3);
let unsubscribeScroll: (() => void) | null = null;
let unsubscribeFire: (() => void) | null = null;
let resizeObserver: ResizeObserver | null = null;
let raf = 0;
let lastTs = 0;
let clip: SpriteClip | null = null;
let frameIndex = 0;
let elapsed = 0;

onMounted(() => {
    unsubscribeScroll = onParallaxScroll((next) => {
        scrollX.value = next;
    });
    unsubscribeFire = onBackdropFire((next) => {
        fireMode.value = next;
    });
    if (rootEl.value) {
        resizeObserver = new ResizeObserver(() => {
            const height = rootEl.value?.clientHeight ?? 800;
            // Whole-number scales keep the pixels crisp.
            fireScale.value = backdropFireScale(height);
        });
        resizeObserver.observe(rootEl.value);
    }
    raf = requestAnimationFrame(tick);
});

onBeforeUnmount(() => {
    unsubscribeScroll?.();
    unsubscribeFire?.();
    resizeObserver?.disconnect();
    cancelAnimationFrame(raf);
});

watch(fireMode, async (mode) => {
    clip = mode ? campfireLargeSheet.clips[mode] : null;
    frameIndex = 0;
    elapsed = 0;
    await nextTick();
    applyFrame();
});

function applyFrame() {
    const frame = clip?.frames[frameIndex];
    if (fireEl.value && frame) {
        fireEl.value.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
    }
}

function tick(ts: number) {
    raf = requestAnimationFrame(tick);
    if (!lastTs) {
        lastTs = ts;
    }
    const delta = Math.min(ts - lastTs, 250);
    lastTs = ts;
    if (!clip || clip.frames.length < 2) {
        return;
    }
    elapsed += delta;
    const frame = clip.frames[frameIndex];
    if (frame && elapsed >= frame.duration) {
        elapsed = 0;
        frameIndex = (frameIndex + 1) % clip.frames.length;
        applyFrame();
    }
}

// Centred behind the goblin row, drifting a little as it scrolls.
const fireLeft = computed(() => `calc(50% - ${scrollX.value * fireParallax}px)`);

const fireStyle = computed(() => ({
    left: fireLeft.value,
    bottom: `${fireBaseFromBottomPx - fireSheetFootRows * fireScale.value}px`,
    width: `${campfireLargeSheet.frameWidth}px`,
    height: `${campfireLargeSheet.frameHeight}px`,
    backgroundImage: `url(${campfireLargeSheet.url})`,
    backgroundSize: `${campfireLargeSheet.width}px ${campfireLargeSheet.height}px`,
    transform: `translateX(-50%) scale(${fireScale.value})`,
}));

const lightStyle = computed(() => ({
    '--fire-x': fireLeft.value,
    '--fire-y': `calc(100% - ${fireBaseFromBottomPx + fireLightRows * fireScale.value}px)`,
}));

function layerStyle(src: string, factor: number) {
    return {
        backgroundImage: `url(${src})`,
        backgroundPosition: `${-scrollX.value * factor}px bottom`,
    };
}
</script>

<style scoped>
.forest-backdrop {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
}

.forest-layer {
    position: absolute;
    inset: 0;
    background-repeat: repeat-x;
    background-size: auto 100%;
    image-rendering: pixelated;
    image-rendering: crisp-edges;
    will-change: background-position;
    transition: filter 0.8s ease;
}

/* Evening falls a little whenever there's a fire to sit round. */
.has-fire .forest-layer {
    filter: brightness(0.82);
}

.fire-smoking .forest-layer {
    filter: brightness(0.7) saturate(0.85);
}

.fire-charcoal .forest-layer {
    filter: brightness(0.66) saturate(0.55);
}

.fire-vignette,
.fire-light {
    position: absolute;
    inset: 0;
    transition: opacity 0.8s ease;
}

.fire-vignette {
    background: radial-gradient(
        ellipse 75% 85% at 50% 80%,
        rgba(0, 0, 0, 0) 40%,
        rgba(2, 4, 3, 0.55) 100%
    );
}

.fire-light {
    mix-blend-mode: screen;
    opacity: 0;
    background: radial-gradient(
        ellipse 38% 48% at var(--fire-x) var(--fire-y),
        rgba(255, 168, 72, 0.5),
        rgba(232, 104, 40, 0.18) 45%,
        rgba(200, 70, 30, 0) 100%
    );
}

.fire-roaring .fire-light {
    opacity: 1;
    animation: fire-light-flicker 1.1s ease-in-out infinite alternate;
}

.fire-small .fire-light {
    opacity: 0.5;
    animation: fire-light-flicker 1.8s ease-in-out infinite alternate;
}

.fire-smoking .fire-light {
    opacity: 0.16;
}

.backdrop-fire {
    position: absolute;
    background-repeat: no-repeat;
    image-rendering: pixelated;
    image-rendering: crisp-edges;
    transform-origin: center bottom;
}

.fire-charcoal .backdrop-fire {
    filter: brightness(0.85);
}

@keyframes fire-light-flicker {
    0% {
        filter: brightness(0.86);
    }
    45% {
        filter: brightness(1.08);
    }
    70% {
        filter: brightness(0.94);
    }
    100% {
        filter: brightness(1.12);
    }
}
</style>
