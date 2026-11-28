<template>
    <div
        ref="rootEl"
        class="scroll-root"
        :class="`is-${placement}`"
        @click.self="placement !== 'inline' && emit('close')"
    >
        <div ref="dockEl" class="scroll-dock">
            <div ref="sheetEl" class="scroll-sheet">
                <canvas ref="artEl" class="scroll-art" aria-hidden="true" />
                <div ref="bodyEl" class="scroll-body parchment" @scroll="onScroll">
                    <p v-if="subtitle" class="scroll-subtitle">{{ subtitle }}</p>
                    <slot />
                </div>
            </div>
            <TitleBanner ref="bannerRef" class="scroll-banner" :title="title" :max-width="bannerMaxWidth" />
            <nav ref="runesEl" class="scroll-runes" :aria-label="`${title} actions`">
                <RuneButton v-if="closable" icon="close" label="Close" @click="emit('close')" />
                <slot name="runes" />
            </nav>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import '@fontsource/vt323/400.css';
import './parchment.css';
import RuneButton from './RuneButton.vue';
import { ScrollArt, ScrollWinder, scrollPixelScale } from './scrollArt.js';
import { registerScroll, unrollScroll } from './scrollMotion.js';
import TitleBanner from './TitleBanner.vue';

/**
 * A pixel-art parchment scroll holding a panel: a red banner with the title
 * hangs over the top roll, action runes sit tucked under the roll's right
 * end, and the rolls wind as the writing scrolls.
 *
 * - `side`: a tall scroll down the right of the screen, over a dimmed backdrop.
 * - `center`: a scroll in the middle of the screen, over a dimmed backdrop.
 * - `inline`: just the scroll; the parent positions it (give it a class).
 *
 * It unrolls as it arrives; wrap it in `<Transition :css="false"
 * @leave="rollAway">` (scrollMotion.ts) to roll it up as it goes.
 */
withDefaults(defineProps<{
    title: string;
    subtitle?: string | null;
    placement?: 'side' | 'center' | 'inline';
    closable?: boolean;
}>(), {
    subtitle: null,
    placement: 'side',
    closable: true,
});

const emit = defineEmits<{ close: [] }>();

const rootEl = ref<HTMLElement | null>(null);
const bannerRef = ref<{ $el: HTMLElement } | null>(null);
const runesEl = ref<HTMLElement | null>(null);
const dockEl = ref<HTMLElement | null>(null);
const sheetEl = ref<HTMLElement | null>(null);
const artEl = ref<HTMLCanvasElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);
const bannerMaxWidth = ref(300);

let art: ScrollArt | null = null;
let winder: ScrollWinder | null = null;
let observer: ResizeObserver | null = null;

onMounted(() => {
    if (!artEl.value || !sheetEl.value) {
        return;
    }
    art = new ScrollArt(artEl.value);
    winder = new ScrollWinder(art);
    layout();
    winder.snap(0);
    observer = new ResizeObserver(layout);
    observer.observe(sheetEl.value);
    if (rootEl.value && bodyEl.value) {
        const scroll = {
            art,
            content: bodyEl.value,
            banner: bannerRef.value?.$el ?? null,
            runes: runesEl.value,
        };
        registerScroll(rootEl.value, scroll);
        void unrollScroll(scroll);
    }
});

onBeforeUnmount(() => {
    observer?.disconnect();
    winder?.stop();
});

function layout() {
    if (!sheetEl.value || !art) {
        return;
    }
    art.resize(sheetEl.value.clientWidth, sheetEl.value.clientHeight);
    bannerMaxWidth.value = Math.max(150, sheetEl.value.clientWidth - 120);
}

/** The paper travels with the writing; the rolls wind after it. */
function onScroll() {
    if (bodyEl.value) {
        winder?.windTo(bodyEl.value.scrollTop / scrollPixelScale);
    }
}

/** Scroll the writing back to the top (e.g. when the panel's content changes). */
function scrollToTop() {
    bodyEl.value?.scrollTo({ top: 0 });
}

/** Scroll to the end of the writing (e.g. a chat's newest message). */
function scrollToBottom(smooth = false) {
    const body = bodyEl.value;
    if (body) {
        body.scrollTo({ top: body.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    }
}

/** Whether the writing is scrolled (nearly) to the end. */
function isAtBottom(): boolean {
    const body = bodyEl.value;
    return !body || body.scrollHeight - body.scrollTop - body.clientHeight < 48;
}

defineExpose({ scrollToTop, scrollToBottom, isAtBottom });
</script>

<style scoped>
/* Sizes are multiples of the 3px art pixel so the frame lines up; the geometry
   matches the thread terminal's scroll. */
.scroll-root.is-side,
.scroll-root.is-center {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(10, 16, 12, 0.35);
    animation: scroll-dim 0.25s ease-out both;
}

@keyframes scroll-dim {
    from {
        background: rgba(10, 16, 12, 0);
    }
}

.scroll-root.is-inline {
    pointer-events: none;
}

.scroll-dock {
    position: absolute;
    font-family: "VT323", "SF Mono", Menlo, monospace;
    color: #3b2412;
}

.is-side .scroll-dock {
    top: 9px;
    right: 9px;
    bottom: 9px;
    width: min(498px, calc(100% - 18px));
}

.is-center .scroll-dock {
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(840px, calc(100% - 24px));
    height: min(780px, calc(100% - 24px));
}

.is-inline .scroll-dock {
    inset: 0;
}

.scroll-sheet {
    position: absolute;
    z-index: 1;
    top: 42px;
    left: 0;
    right: 18px;
    bottom: 0;
    /* The sheet's box overlaps the rune stones tucked under its roll; only the
       writing area takes the pointer. */
    pointer-events: none;
    filter: drop-shadow(0 9px 0 rgba(0, 0, 0, 0.28)) drop-shadow(0 14px 24px rgba(0, 0, 0, 0.4));
}

.scroll-art {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
}

/* Writing area: inside the rolls and the torn edges. */
.scroll-body {
    position: absolute;
    inset: 39px 33px 36px 39px;
    padding: 6px 6px 12px;
    overflow-y: auto;
    overflow-x: hidden;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.scroll-subtitle {
    margin: 0;
    font-size: 1.3rem;
    color: #7a5a36;
    text-align: center;
}

/* Hangs centred over the scroll, its pole just above the top roll. */
.scroll-banner {
    position: absolute;
    top: 0;
    left: calc((100% - 18px) / 2);
    transform: translateX(-50%);
    z-index: 2;
    pointer-events: auto;
}

/* Behind the sheet so the roll overlaps the top stone and shadows it. */
.scroll-runes {
    position: absolute;
    z-index: 0;
    top: 72px;
    right: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
    pointer-events: auto;
}
</style>
