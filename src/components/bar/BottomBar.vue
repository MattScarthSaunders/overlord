<template>
    <!-- Rises into place as the loading screen lifts. -->
    <footer ref="barEl" class="bottom-bar" :class="{ 'is-lowered': !appRevealed }">
        <!-- The bar itself: a crumbling stone wall, full height where things sit on it. -->
        <canvas ref="wallEl" class="bar-wall" aria-hidden="true" />
        <UsageOrb
            class="orb-left"
            :name="orbs.left ? providerLabel[orbs.left] : ''"
            :crest="orbs.left"
            side="left"
            :usage="orbs.left ? usageFor(orbs.left) : null"
            :tones="orbs.left ? providerTones[orbs.left] : providerTones.claude"
        />
        <!-- Something sat on top of the left orb. -->
        <div class="bar-perch">
            <slot name="perch" />
        </div>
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
            The runes: this view's own on the left (#view), then a divider, and
            those that are always there (the default slot). The whole group is
            kept centred: with no view runes the permanent ones sit in the
            middle, and as view runes come in they slide right to make room.
        -->
        <div
            ref="middleEl"
            class="bar-middle"
            @pointerover="showHint"
            @pointerout="hideHint"
            @focusin="showHint"
            @focusout="hideHint"
        >
            <div class="bar-view" :style="{ width: `${viewWidth ? viewWidth + dividerSpan : 0}px` }">
                <div ref="viewEl" class="bar-view-runes">
                    <slot name="view" />
                </div>
                <span class="bar-divider" :class="{ 'is-shown': viewWidth > 0 }" aria-hidden="true" />
            </div>
            <div class="bar-always">
                <slot />
            </div>
        </div>
        <XpBar @level-up="announceLevel" />
        <UsageOrb
            class="orb-right"
            :name="orbs.right ? providerLabel[orbs.right] : ''"
            :crest="orbs.right"
            side="right"
            :usage="orbs.right ? usageFor(orbs.right) : null"
            :tones="orbs.right ? providerTones[orbs.right] : providerTones.cursor"
        />
    </footer>
</template>

<script setup lang="ts">
import { unlocksBetween } from '../../../electron/progress/Unlocks.js';
import { appRevealed } from '../../loading/LoadingScreen.js';
import { onBeforeUnmount, onMounted, provide, ref } from 'vue';
import type { AgentProvider, AppSettings, ProviderUsage } from '../../../electron/Api.js';
import { providerLabel } from '../../../electron/adapters/types.js';
import UsageOrb from './UsageOrb.vue';
import XpBar from './XpBar.vue';
import TitleBanner from '../scroll/TitleBanner.vue';
import { scrollPixelScale } from '../scroll/scrollArt.js';
import { drawStoneWall } from './stoneWall.js';

const barEl = ref<HTMLElement | null>(null);
const wallEl = ref<HTMLCanvasElement | null>(null);
const middleEl = ref<HTMLElement | null>(null);
// The wall keeps a fixed stretch clear round the middle, wide enough for the
// most runes the bar ever has (this view's, the five that are always there,
// the hall of fame's once claimed and the update's while one's out: a 42px
// stone and a 9px gap each).
const middleKeepPx = 534;
// Between the view's runes and the permanent ones: the divider and a gap either side.
const dividerSpan = 27;
const viewEl = ref<HTMLElement | null>(null);
/** How wide this view's runes are (0 with none); the group re-centres on it. */
const viewWidth = ref(0);
let viewObserver: ResizeObserver | null = null;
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

// Each provider's liquid: its first limit on the left, its second on the right.
const providerTones: Record<AgentProvider, Array<{ light: string; dark: string }>> = {
    // Claude's embers: session, then weekly.
    claude: [
        { light: '#f08a4b', dark: '#8c2f12' },
        { light: '#d65f3a', dark: '#6a1f0e' },
    ],
    // Cursor's arcane blue.
    cursor: [
        { light: '#5fb4ff', dark: '#123c8a' },
        { light: '#7f8cff', dark: '#22277a' },
    ],
    // Codex's periwinkle cloud.
    codex: [
        { light: '#8f8cff', dark: '#2b2a8f' },
        { light: '#b28cff', dark: '#4a2a8f' },
    ],
    // Antigravity's greens and golds.
    antigravity: [
        { light: '#5fd48a', dark: '#14663a' },
        { light: '#ffd25f', dark: '#8a5a12' },
    ],
};

// Whose usage each orb shows (Settings › Usage orbs).
const orbs = ref<AppSettings['orbs']>({ left: 'claude', right: 'cursor' });

const usage = ref<ProviderUsage[] | null>(null);
let timer = 0;

function usageFor(provider: AgentProvider): ProviderUsage | null {
    return usage.value?.find((entry) => entry.provider === provider) ?? null;
}

async function load() {
    if (!window.overlordApp) {
        return;
    }
    try {
        orbs.value = (await window.overlordApp.getSettings()).orbs ?? orbs.value;
        usage.value = await window.overlordApp.getUsageLimits();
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
    window.addEventListener('overlord:usage-settings', load);
});

onMounted(() => {
    if (viewEl.value) {
        viewObserver = new ResizeObserver(() => {
            viewWidth.value = viewEl.value?.offsetWidth ?? 0;
        });
        viewObserver.observe(viewEl.value);
    }
});

onBeforeUnmount(() => {
    viewObserver?.disconnect();
    window.clearInterval(timer);
    window.clearTimeout(hideTimer);
    wallObserver?.disconnect();
    cancelAnimationFrame(wallFrame);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('overlord:usage-settings', load);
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

/* On top of the left orb: the one spot no goblin reaches, however narrow the window. */
.bar-perch {
    position: absolute;
    left: 48px;
    bottom: 123px;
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
}

/* This view's runes, up against the divider. */
.bar-view {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    /* Grows and shrinks as view runes come and go: the group slides to stay centred. */
    transition: width 0.28s ease;
}

.bar-view-runes {
    flex: none;
    display: flex;
    align-items: center;
}

.bar-always {
    display: flex;
    align-items: center;
    gap: 9px;
}

.bar-divider {
    flex: none;
    width: 3px;
    height: 30px;
    margin: 0 12px;
    background: rgba(190, 210, 180, 0.22);
    opacity: 0;
    transition: opacity 0.2s ease;
}

.bar-divider.is-shown {
    opacity: 1;
}
</style>
