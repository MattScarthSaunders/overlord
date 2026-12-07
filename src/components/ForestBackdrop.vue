<template>
    <div
        ref="rootEl"
        class="forest-backdrop"
        :class="[fireMode ? `has-fire fire-${fireMode}` : '', { 'has-banner': bannerCrest }]"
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
        <!-- The overlord's statue (level 100): on the open threads page, just behind the fire. -->
        <div v-if="statueShown && hasUnlocked('statue')" class="camp-statue" :style="statueStyle">
            <OverlordStatue :scale="statueScale" />
            <div class="statue-plinth">
                <span class="statue-plaque">Our Overlord</span>
            </div>
        </div>
        <!-- Time slowed (src/forest/timeScale.ts): the colour drains from
             everything behind the fire. -->
        <div class="time-slow-veil" />
        <template v-if="fireMode">
            <!-- Thread view: we've walked up to the workspace's campfire. -->
            <div class="fire-vignette" />
            <!-- A horde's thread view: its banner stands where the fire would. -->
            <canvas
                v-if="bannerCrest"
                ref="bannerEl"
                class="backdrop-banner"
                :style="bannerStyle"
            />
            <template v-else>
                <div
                    class="fire-light"
                    :style="lightStyle"
                />
                <div
                    ref="fireEl"
                    class="backdrop-fire"
                    :class="{ 'is-targeted': fireTargeted }"
                    :style="fireStyle"
                />
                <!-- A goblin going into the flames: they flare up (re-made each time to replay). -->
                <div
                    v-if="flareKey"
                    :key="flareKey"
                    class="fire-flare"
                    :style="lightStyle"
                />
            </template>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { bannerHeight, bannerWidth, showBanner, type BannerArt } from './crest/bannerArt.js';
import type { Crest } from './crest/crestArt.js';
import layer1 from '../assets/forestBackground/1.png';
import layer2 from '../assets/forestBackground/2.png';
import layer3 from '../assets/forestBackground/3.png';
import layer4 from '../assets/forestBackground/4.png';
import {
    campfireLargeSheet,
    type CampfireClipId,
    type SpriteClip,
} from '../assets/campfire/CampfireSheet.js';
import {
    backdropFireScale,
    fireBaseFromBottomPx,
    fireParallax,
    fireSheetFootRows,
    fireRingRowsUp,
    onBackdropBanner,
    onBackdropFire,
    onBackdropFireEffect,
    onBackdropStatue,
} from '../forest/backdropFire.js';
import { onParallaxScroll } from '../forest/parallaxScroll.js';
import { timeScale } from '../forest/timeScale.js';
import { hasUnlocked } from '../progress/level.js';
import OverlordStatue from './overlord/OverlordStatue.vue';

// Art rows from the stones up to the middle of a roaring fire (where the light comes from).
const fireLightRows = 52;

const rootEl = ref<HTMLElement | null>(null);
const fireEl = ref<HTMLElement | null>(null);
const scrollX = ref(0);
const fireMode = ref<CampfireClipId | null>(null);
const bannerEl = ref<HTMLCanvasElement | null>(null);
const bannerCrest = ref<Crest | null>(null);
let unsubscribeBanner: (() => void) | null = null;
let banner: BannerArt | null = null;
const fireScale = ref(3);
let unsubscribeScroll: (() => void) | null = null;
let unsubscribeFire: (() => void) | null = null;
let unsubscribeFireEffect: (() => void) | null = null;
const fireTargeted = ref(false);
const flareKey = ref(0);
let unsubscribeStatue: (() => void) | null = null;
const statueShown = ref(false);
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
    unsubscribeFireEffect = onBackdropFireEffect((next) => {
        fireTargeted.value = next.targeted;
        flareKey.value = next.flare;
    });
    unsubscribeBanner = onBackdropBanner((crest) => {
        bannerCrest.value = crest;
    });
    unsubscribeStatue = onBackdropStatue((shown) => {
        statueShown.value = shown;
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
    unsubscribeFireEffect?.();
    unsubscribeBanner?.();
    banner?.stop();
    unsubscribeStatue?.();
    resizeObserver?.disconnect();
    cancelAnimationFrame(raf);
});

// Put the banner up whenever one is shown (its canvas is new each time), and
// take it down (stop its wind) when it goes.
watch(bannerEl, (el) => {
    banner?.stop();
    banner = el && bannerCrest.value ? showBanner(el, bannerCrest.value) : null;
});
watch(bannerCrest, (crest) => {
    if (bannerEl.value && crest) {
        banner?.stop();
        banner = showBanner(bannerEl.value, crest);
    }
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
    // Slowed with the rest of the camp (a goblin held over it).
    const delta = Math.min(ts - lastTs, 250) * timeScale();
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

// A size bigger than the fire's scale, so the banner stands over the goblins
// gathered round it; its pole's foot in the middle of the fire's stone ring.
const bannerScale = computed(() => fireScale.value + 1);
const bannerStyle = computed(() => ({
    left: fireLeft.value,
    bottom: `${fireBaseFromBottomPx + (fireRingRowsUp - fireSheetFootRows) * fireScale.value}px`,
    width: `${bannerWidth}px`,
    height: `${bannerHeight}px`,
    transform: `translateX(-50%) scale(${bannerScale.value})`,
}));

// Well back behind the fire, at the far side of the clearing (the fire only
// reaches the foot of its plinth), and a size bigger than the fire, so it
// reads as a big statue further off rather than something in the flames.
// Both follow the fire's scale, so they keep together as the window resizes.
const statueScale = computed(() => fireScale.value + 1);
const statueStyle = computed(() => ({
    left: fireLeft.value,
    bottom: `${fireBaseFromBottomPx + 34 * fireScale.value}px`,
    '--statue-scale': statueScale.value,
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

.camp-statue {
    position: absolute;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    /* A touch dimmer than the fire's ring: it's further off. */
    filter: brightness(0.88) drop-shadow(0 4px 0 rgba(0, 0, 0, 0.35));
}

/* Its shadow on the ground, so it stands rather than floats. */
.camp-statue::after {
    content: '';
    position: absolute;
    left: 50%;
    bottom: calc(-6px * var(--statue-scale));
    width: calc(90px * var(--statue-scale));
    height: calc(10px * var(--statue-scale));
    transform: translateX(-50%);
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0));
    z-index: -1;
}

/* A plain stone block with a brass plaque, sized with the statue. */
.statue-plinth {
    width: calc(64px * var(--statue-scale));
    height: calc(16px * var(--statue-scale));
    /* His feet stand on it (the art has a few clear rows below them). */
    margin-top: calc(-3px * var(--statue-scale));
    display: flex;
    align-items: center;
    justify-content: center;
    border: 3px solid #262622;
    background:
        linear-gradient(#9b9b91 0 3px, transparent 3px),
        repeating-linear-gradient(90deg, #7b7c74 0 30px, #5c5d57 30px 33px);
    box-shadow: inset 0 -4px 0 #5c5d57;
}

.statue-plaque {
    padding: 0 6px;
    border: 2px solid #5a3a10;
    background: #c48f2e;
    color: #3a2410;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    font-size: calc(0.45rem * var(--statue-scale));
    line-height: 1.1;
    text-transform: uppercase;
    letter-spacing: 1px;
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

.time-slow-veil {
    position: absolute;
    inset: 0;
    pointer-events: none;
    backdrop-filter: saturate(0.25) brightness(0.72);
    opacity: 0;
    transition: opacity 0.45s ease;
}

:global(html.time-slowed) .time-slow-veil {
    opacity: 1;
}

/* A goblin held over it: a crisp red outline round the flames' pixels. */
.backdrop-fire.is-targeted {
    filter:
        drop-shadow(1px 0 0 #e0262a)
        drop-shadow(-1px 0 0 #e0262a)
        drop-shadow(0 1px 0 #e0262a)
        drop-shadow(0 -1px 0 #e0262a)
        drop-shadow(0 0 6px rgba(224, 38, 42, 0.6));
}

/* A goblin going in: a burst of light round the fire that fades. */
.fire-flare {
    position: absolute;
    inset: 0;
    pointer-events: none;
    mix-blend-mode: screen;
    background: radial-gradient(
        ellipse 30% 40% at var(--fire-x) var(--fire-y),
        rgba(255, 206, 110, 0.9),
        rgba(255, 120, 40, 0.35) 40%,
        rgba(255, 80, 20, 0) 100%
    );
    animation: fire-flare 1.2s ease-out forwards;
}

@keyframes fire-flare {
    from {
        opacity: 0;
    }
    15% {
        opacity: 1;
    }
    to {
        opacity: 0;
    }
}

.backdrop-banner {
    position: absolute;
    image-rendering: pixelated;
    image-rendering: crisp-edges;
    transform-origin: center bottom;
}

.fire-smoking .backdrop-banner {
    filter: brightness(0.88);
}

.fire-charcoal .backdrop-banner {
    filter: saturate(0.6) brightness(0.8);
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
