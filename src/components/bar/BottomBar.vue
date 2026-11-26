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
        <div class="bar-middle">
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
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { AgentProvider, ProviderUsage } from '../../../electron/Api.js';
import UsageOrb from './UsageOrb.vue';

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
