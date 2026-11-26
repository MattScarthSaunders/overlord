<template>
    <footer class="bottom-bar">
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
                    :max-width="360"
                />
            </div>
        </Transition>
        <div
            class="bar-middle"
            @pointerover="showHint"
            @pointerout="hideHint"
            @focusin="showHint"
            @focusout="hideHint"
        >
            <slot />
        </div>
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
import { onBeforeUnmount, onMounted, provide, ref } from 'vue';
import type { AgentProvider, ProviderUsage } from '../../../electron/Api.js';
import UsageOrb from './UsageOrb.vue';
import TitleBanner from '../scroll/TitleBanner.vue';

// The bar names its runes on its banner, not with the browser's tooltip.
provide('runeNativeTooltip', false);

// The last rune's name (kept while the banner furls away) and whether it's up.
const hint = ref('');
const hintShown = ref(false);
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
    hintShown.value = true;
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
    // Settings turned an orb on or off.
    window.addEventListener('agent-controller:usage-settings', load);
});

onBeforeUnmount(() => {
    window.clearInterval(timer);
    window.clearTimeout(hideTimer);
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
    background:
        linear-gradient(to bottom, rgba(120, 104, 84, 0.35), rgba(0, 0, 0, 0) 3px),
        linear-gradient(to bottom, #1b1814, #0d0b09);
    border-top: 2px solid #3d362e;
    box-shadow: 0 -6px 16px rgba(0, 0, 0, 0.55);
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
</style>
