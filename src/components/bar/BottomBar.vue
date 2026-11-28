<template>
    <!-- Rises into place as the loading screen lifts. -->
    <footer ref="barEl" class="bottom-bar" :class="{ 'is-lowered': !appRevealed }">
        <!-- The bar itself: a crumbling stone wall, full height where things sit on it. -->
        <canvas ref="wallEl" class="bar-wall" aria-hidden="true" />
        <UsageOrb
            class="orb-left"
            name="Claude"
            crest="claude"
            side="left"
            :usage="usageFor('claude')"
            :tones="claudeTones"
        />
        <!--
            What the hovered rune does, on a banner over the bar's top edge: it
            unfurls in place (again for each rune), and when nothing's hovered
            it furls up and sinks behind the bar.
        -->
        <Transition name="bar-banner">
            <div v-if="hintShown" class="bar-banner">
                <TitleBanner
                    :key="hint"
                    class="bar-banner-cloth"
                    :title="hint"
                    :max-width="hintWidth"
                />
            </div>
        </Transition>
        <!--
            The runes: this view's own on the left (#view), and those that are
            always there on the right (the default slot). The middle is a fixed
            width, so the right-hand runes stay put whatever the view has.
        -->
        <div
            ref="middleEl"
            class="bar-middle"
            :style="{ width: `${middleKeepPx}px` }"
            @pointerover="showHint"
            @pointerout="hideHint"
            @focusin="showHint"
            @focusout="hideHint"
        >
            <div class="bar-view">
                <slot name="view" />
            </div>
            <span class="bar-divider" aria-hidden="true" />
            <div class="bar-always">
                <slot />
            </div>
        </div>
        <XpBar @level-up="announceLevel" />
        <UsageOrb
            class="orb-right"
            name="Cursor"
            crest="cursor"
            side="right"
            :usage="usageFor('cursor')"
            :tones="cursorTones"
        />
    </footer>
</template>

<script setup lang="ts">
import { unlocksBetween } from '../../../electron/progress/Unlocks.js';
import { appRevealed } from '../../loading/LoadingScreen.js';
import { onBeforeUnmount, onMounted, provide, ref } from 'vue';
import type { AgentProvider, ProviderUsage } from '../../../electron/Api.js';
import UsageOrb from './UsageOrb.vue';
import XpBar from './XpBar.vue';
import TitleBanner from '../scroll/TitleBanner.vue';
import { scrollPixelScale } from '../scroll/scrollArt.js';
import { drawStoneWall } from './stoneWall.js';

const barEl = ref<HTMLElement | null>(null);
const wallEl = ref<HTMLCanvasElement | null>(null);
const middleEl = ref<HTMLElement | null>(null);
// The runes' stretch, in css px: room for the most view runes (three, inside a
// workspace) and the four that are always there, either side of the divider.
// Room for this view's runes and the five that are always there.
const middleKeepPx = 432;
let wallObserver: ResizeObserver | null = null;
let wallFrame = 0;
// The wall's canvas reaches this far above the bar, for the humps of wall
// that rise past its edge into the scene.
const wallOverhang = 18;

/** Redraw the wall to the bar's size, standing tall under the orbs and buttons. */
function drawWall() {
    cancelAnimationFrame(wallFrame);
    wallFrame = requestAnimationFrame(() => {
        const bar = barEl.value;
        const canvas = wallEl.value;
        if (!bar || !canvas) {
            return;
        }
        const box = bar.getBoundingClientRect();
        if (box.width === 0) {
            return;
        }
        const margin = 16;
        const keep = [...bar.querySelectorAll('.usage-orb')]
            .map((el) => el.getBoundingClientRect())
            .map((r) => ({ from: r.left - box.left - margin, to: r.right - box.left + margin }));
        // The runes' stretch: a fixed span round the middle, wide enough for the
        // most runes any view has, so the boards stay put as views swap runes.
        keep.push({
            from: box.width / 2 - middleKeepPx / 2 - margin,
            to: box.width / 2 + middleKeepPx / 2 + margin,
        });
        // A fallen-in hole is about an orb wide.
        const orb = bar.querySelector('.usage-orb')?.getBoundingClientRect();
        drawStoneWall(canvas, box.width, box.height, scrollPixelScale, keep, {
            overhang: wallOverhang,
            holeWidth: orb?.width || 96,
        });
    });
}

// The bar names its runes on its banner, not with the browser's tooltip.
provide('runeNativeTooltip', false);

// The last rune's name (kept while the banner furls away) and whether it's up.
const hint = ref('');
const hintShown = ref(false);
// Level-up news is longer than a rune's name.
const hintWidth = ref(360);
let hideTimer = 0;

/** The rune under the pointer (or focused): show its name. */
function showHint(event: Event) {
    const rune = (event.target as Element | null)?.closest?.('.rune-button');
    const label = rune?.getAttribute('aria-label');
    if (!rune || !label || (rune as HTMLButtonElement).disabled) {
        return;
    }
    window.clearTimeout(hideTimer);
    hint.value = label;
    hintWidth.value = 360;
    hintShown.value = true;
}

/** A level gained: say so on the banner for a moment. */
/** Levelled up: say so, and whether there's a reward to claim (electron/progress/Unlocks.ts). */
function announceLevel(level: number, from: number) {
    window.clearTimeout(hideTimer);
    const rewards = unlocksBetween(from, level).length;
    hint.value = rewards ? `Level ${level}! ${rewards > 1 ? 'Rewards' : 'A reward'} to claim, top left.` : `Level ${level}!`;
    hintWidth.value = rewards ? 560 : 360;
    hintShown.value = true;
    hideTimer = window.setTimeout(() => {
        hintShown.value = false;
    }, rewards ? 4200 : 2600);
}

/** Left it: hide the banner, unless the next rune is straight after. */
function hideHint() {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
        hintShown.value = false;
    }, 80);
}

// How often the orbs refill from the providers (ms).
const refreshMs = 60_000;

// Claude's embers: session on the left, weekly on the right.
const claudeTones = [
    { light: '#f08a4b', dark: '#8c2f12' },
    { light: '#d65f3a', dark: '#6a1f0e' },
];
// Cursor's arcane blue.
const cursorTones = [
    { light: '#5fb4ff', dark: '#123c8a' },
    { light: '#7f8cff', dark: '#22277a' },
];

const usage = ref<ProviderUsage[] | null>(null);
let timer = 0;

function usageFor(provider: AgentProvider): ProviderUsage | null {
    return usage.value?.find((entry) => entry.provider === provider) ?? null;
}

async function load() {
    if (!window.agentController) {
        return;
    }
    try {
        usage.value = await window.agentController.getUsageLimits();
    } catch {
        // Keep showing the last reading.
    }
}

function onVisible() {
    if (document.visibilityState === 'visible') {
        void load();
    }
}

onMounted(() => {
    void load();
    timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
            void load();
        }
    }, refreshMs);
    document.addEventListener('visibilitychange', onVisible);
    wallObserver = new ResizeObserver(drawWall);
    if (barEl.value) {
        wallObserver.observe(barEl.value);
    }
    drawWall();
    // Settings turned an orb on or off.
    window.addEventListener('agent-controller:usage-settings', load);
});

onBeforeUnmount(() => {
    window.clearInterval(timer);
    window.clearTimeout(hideTimer);
    wallObserver?.disconnect();
    cancelAnimationFrame(wallFrame);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('agent-controller:usage-settings', load);
});
</script>

<style scoped>
.bottom-bar {
    position: relative;
    z-index: 4;
    flex: 0 0 84px;
    height: 84px;
    background: #1a1d19;
    /* (A keyframe animation, not a transition: the app can be revealed before
       the bar has ever been drawn lowered.) */
    animation: bar-rise 0.6s cubic-bezier(0.22, 1, 0.36, 1.12) 0.15s both;
}

/* Below the window, orbs and all, until the app is revealed. */
.bottom-bar.is-lowered {
    transform: translateY(150px);
    animation: none;
}

@keyframes bar-rise {
    from {
        transform: translateY(150px);
    }
    to {
        transform: translateY(0);
    }
}

.bar-wall {
    position: absolute;
    top: -18px;
    left: 0;
    image-rendering: pixelated;
    pointer-events: none;
}

/* The orbs sit low in the bar's ends and rise above it into the scene. */
.orb-left,
.orb-right {
    position: absolute;
    bottom: 12px;
}

.orb-left {
    left: 18px;
}

.orb-right {
    right: 18px;
}

/* Centred over the bar's middle, half above its top edge and half on it. */
.bar-banner {
    position: absolute;
    left: 50%;
    top: 0;
    z-index: 6;
    height: 51px;
    transform: translate(-50%, -50%);
    pointer-events: none;
}

/* Unfurling: the cloth rolls down from the pole, in chunky steps. */
.bar-banner-cloth {
    animation: bar-banner-unfurl 0.2s steps(6, end) both;
}

@keyframes bar-banner-unfurl {
    from {
        clip-path: inset(0 0 calc(100% - 14px) 0);
    }
    to {
        clip-path: inset(0 0 0 0);
    }
}

/*
 * Going: furl up to the pole, then sink behind the bar. The banner straddles
 * the bar's top edge (25.5px down its 51px), so as it sinks, whatever passes
 * below that edge is clipped away, as if behind the bar.
 */
.bar-banner-leave-active {
    animation: bar-banner-furl 0.36s linear both;
}

@keyframes bar-banner-furl {
    0% {
        clip-path: inset(0 0 0 0);
        transform: translate(-50%, -50%);
        animation-timing-function: steps(6, end);
    }
    45% {
        clip-path: inset(0 0 37px 0);
        transform: translate(-50%, -50%);
        animation-timing-function: ease-in;
    }
    65% {
        clip-path: inset(0 0 37px 0);
        transform: translate(-50%, calc(-50% + 11.5px));
        animation-timing-function: linear;
    }
    100% {
        clip-path: inset(0 0 51px 0);
        transform: translate(-50%, calc(-50% + 26px));
    }
}

.bar-middle {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    gap: 9px;
}

/* This view's runes, up against the divider. */
.bar-view {
    flex: 1;
    min-width: 0;
    display: flex;
    justify-content: flex-end;
}

.bar-always {
    display: flex;
    align-items: center;
    gap: 9px;
}

.bar-divider {
    width: 3px;
    height: 30px;
    margin: 0 3px;
    background: rgba(190, 210, 180, 0.22);
}
</style>
