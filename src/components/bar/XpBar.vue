<template>
    <!--
        Along the very bottom of the window: how far into the level. The level
        and where the XP came from show on hover. Hidden while neither usage
        tracker is on and nothing has been earned.
    -->
    <div
        v-if="shown"
        class="xp-bar"
        :class="{ 'is-locked': locked, 'is-levelling': levelling }"
        tabindex="0"
        :aria-label="summary"
        @pointerenter="tipShown = true"
        @pointerleave="tipShown = false"
        @focus="tipShown = true"
        @blur="tipShown = false"
    >
        <div class="xp-trough" aria-hidden="true">
            <div class="xp-fill" :style="{ width: `${fillPercent}%` }" />
            <div class="xp-notches" />
        </div>
        <Transition name="xp-tip">
            <div v-if="tipShown && status" class="xp-tip" role="tooltip">
                <HangingBanner :width="340" pole="top" :cloth="xpCloth">
                    <strong class="tip-name">Level {{ level }}</strong>
                    <p v-if="status.forcedLevel !== null" class="tip-line">
                        Set in dev.json. XP still counts, but the level stays here.
                    </p>
                    <p v-else-if="locked" class="tip-line">
                        Level 1 comes when a goblin finishes its first task.
                        <template v-if="status.xp">{{ number(status.xp) }} XP is already waiting.</template>
                    </p>
                    <p v-else-if="status.levelSize" class="tip-line">
                        {{ number(status.intoLevel) }} / {{ number(status.levelSize) }} XP to level {{ level + 1 }}
                    </p>
                    <p v-else class="tip-line">The top. There's nothing left to prove.</p>
                    <p class="tip-line dim">Today {{ number(status.todayXp) }} XP · all told {{ number(status.xp) }} XP</p>
                    <section v-for="provider in status.providers" :key="provider.provider" class="tip-provider">
                        <p class="tip-provider-head">
                            <span class="tip-provider-name">{{ providerLabel[provider.provider] }}</span>
                            <span>{{ number(provider.xp) }} XP<template v-if="status.xp"> · {{ share(provider) }}</template></span>
                        </p>
                        <p v-if="provider.note" class="tip-note">{{ provider.note }}</p>
                        <dl v-if="provider.xp" class="tip-tokens">
                            <dt>Input</dt><dd>{{ tokens(provider.tokens.input) }}</dd>
                            <dt>Output</dt><dd>{{ tokens(provider.tokens.output) }}</dd>
                            <dt>Cache writes</dt><dd>{{ tokens(provider.tokens.cacheWrite) }}</dd>
                            <dt>Cache reads</dt><dd>{{ tokens(provider.tokens.cacheRead) }}</dd>
                            <dt>At list prices</dt><dd>${{ provider.dollars.toFixed(2) }}</dd>
                        </dl>
                    </section>
                    <p class="tip-line dim small">
                        XP is what the tokens would cost at list API prices: 1,000 XP to the dollar.
                    </p>
                </HangingBanner>
            </div>
        </Transition>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ProgressProvider, ProgressStatus } from '../../../electron/Api.js';
import { providerLabel } from '../../../electron/adapters/types.js';
import HangingBanner from '../scroll/HangingBanner.vue';
import type { BannerCloth } from '../scroll/bannerCloth.js';

/** The XP bar: tokens burned as levels (electron/progress/). */
const emit = defineEmits<{ levelUp: [level: number, from: number] }>();

// Mossy green, like the bar's fill.
const xpCloth: BannerCloth = {
    cloth: '#2f6a2a',
    clothLight: '#468a3a',
    clothFold: '#21501d',
    trim: '#d9a441',
    trimLight: '#f2cf6b',
    weave: 'folds',
};

const status = ref<ProgressStatus | null>(null);
const tipShown = ref(false);
const levelling = ref(false);
let unsubscribe: (() => void) | null = null;
let levelTimer = 0;

const level = computed(() => status.value?.level ?? 0);
const locked = computed(() => level.value === 0);
// Nothing to show while neither tracker is on and nothing's been earned.
const shown = computed(() => Boolean(status.value
    && (status.value.tracking || status.value.xp > 0 || status.value.forcedLevel !== null)));
const fillPercent = computed(() => {
    const current = status.value;
    if (!current || locked.value) {
        return 0;
    }
    if (!current.levelSize) {
        return 100;
    }
    return Math.min(100, (current.intoLevel / current.levelSize) * 100);
});
const summary = computed(() => {
    const current = status.value;
    if (!current) {
        return 'Experience';
    }
    if (locked.value) {
        return 'Level 0: finish a task to reach level 1';
    }
    return current.levelSize
        ? `Level ${level.value}: ${number(current.intoLevel)} of ${number(current.levelSize)} XP to the next`
        : `Level ${level.value}`;
});

function number(value: number): string {
    return Math.round(value).toLocaleString();
}

/** A token count, short: 1.2M, 410k. */
function tokens(count: number): string {
    if (count >= 1e9) {
        return `${(count / 1e9).toFixed(1)}B`;
    }
    if (count >= 1e6) {
        return `${(count / 1e6).toFixed(1)}M`;
    }
    if (count >= 1e3) {
        return `${Math.round(count / 1e3)}k`;
    }
    return String(count);
}

/** A provider's share of all the XP. */
function share(provider: ProgressProvider): string {
    const total = status.value?.xp ?? 0;
    return total ? `${Math.round((provider.xp / total) * 100)}%` : '';
}

onMounted(async () => {
    if (!window.overlordApp) {
        return;
    }
    unsubscribe = window.overlordApp.onProgressEvent((event) => {
        status.value = event.status;
        if (event.type === 'level-up') {
            levelling.value = true;
            window.clearTimeout(levelTimer);
            levelTimer = window.setTimeout(() => {
                levelling.value = false;
            }, 2400);
            emit('levelUp', event.level, event.from);
        }
    });
    status.value = await window.overlordApp.progressStatus();
});

onBeforeUnmount(() => {
    unsubscribe?.();
    window.clearTimeout(levelTimer);
});
</script>

<style scoped>
.xp-bar {
    position: absolute;
    /* The whole width of the window, along its bottom edge. */
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    /* A taller hover target than the strip itself. */
    padding-top: 6px;
    outline: none;
}

/* Iron-framed trough. */
.xp-trough {
    position: relative;
    height: 9px;
    box-sizing: border-box;
    border: 2px solid #0b0d0a;
    border-bottom: 0;
    background: #1d221b;
    box-shadow: inset 0 2px 0 rgba(0, 0, 0, 0.45);
    overflow: hidden;
}

.xp-fill {
    height: 100%;
    background: linear-gradient(#b6f06a 0 33%, #6cc43a 33% 70%, #3f8a22 70%);
    transition: width 1.1s steps(24, end);
}

/* A notch every 5%: twenty segments. */
.xp-notches {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
        to right,
        transparent 0,
        transparent calc(5% - 2px),
        rgba(11, 13, 10, 0.85) calc(5% - 2px),
        rgba(11, 13, 10, 0.85) 5%
    );
    pointer-events: none;
}

.xp-bar.is-locked .xp-trough {
    background: #171a16;
}

/* Levelled up: the bar flares gold. */
.xp-bar.is-levelling .xp-trough {
    animation: xp-flare 2.4s steps(12, end) both;
}

@keyframes xp-flare {
    0%,
    100% {
        box-shadow: inset 0 2px 0 rgba(0, 0, 0, 0.45);
    }
    20%,
    60% {
        box-shadow: 0 0 0 2px #f2cf6b, 0 0 12px 3px rgba(242, 207, 107, 0.7);
    }
}

.xp-tip {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 4px);
    transform: translateX(-50%);
    pointer-events: none;
}

.xp-tip-enter-active {
    animation: xp-tip-in 0.2s steps(6, end) both;
}

.xp-tip-leave-active {
    animation: xp-tip-in 0.16s steps(4, end) reverse both;
}

@keyframes xp-tip-in {
    from {
        clip-path: inset(0 0 calc(100% - 14px) 0);
    }
    to {
        clip-path: inset(0 0 0 0);
    }
}

.tip-name {
    display: block;
    margin-bottom: 2px;
    font-weight: 400;
    font-size: 1.35rem;
    color: #f2cf6b;
}

.tip-line {
    margin: 2px 0 0;
}

.tip-line.dim {
    color: rgba(251, 240, 204, 0.72);
}

.tip-line.small {
    margin-top: 6px;
    font-size: 0.95rem;
}

.tip-provider {
    margin: 6px 0 0;
}

.tip-provider-head {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin: 0;
}

.tip-provider-name {
    color: #f4ead8;
}

.tip-note {
    margin: 1px 0 0;
    font-size: 0.95rem;
    color: rgba(251, 240, 204, 0.72);
}

.tip-tokens {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0 8px;
    margin: 1px 0 0 9px;
    font-size: 0.95rem;
    color: rgba(251, 240, 204, 0.72);
}

.tip-tokens dd {
    margin: 0;
}
</style>
