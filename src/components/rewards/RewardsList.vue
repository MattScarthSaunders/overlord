<template>
    <!--
        The rewards on the overlord's scroll: every one, the level it comes at,
        and whether it's claimed, ready to claim, or still to come. Claiming
        one, the overlord says something about it.
    -->
    <div class="rewards">
        <!-- eslint-disable-next-line vue/no-v-html -- text is escaped first -->
        <p v-if="said" class="rewards-said" v-html="inkMarkdown(said)" />

        <div class="rewards-head">
            <p class="hint">
                Level {{ currentLevel }}.
                <template v-if="rewardsReady.length">
                    {{ rewardsReady.length === 1 ? 'One reward' : `${rewardsReady.length} rewards` }} ready to claim.
                </template>
                <template v-else-if="next">Next up at level {{ next.level }}: {{ next.name.toLowerCase() }}.</template>
                <template v-else>Everything's claimed. You've done it all.</template>
            </p>
            <button v-if="rewardsReady.length > 1" type="button" class="is-primary" :disabled="claiming" @click="claimAll">
                Claim them all
            </button>
        </div>

        <ul class="ink-list">
            <li class="reward is-basics">
                <div class="reward-text">
                    <div class="reward-head">
                        <span class="reward-level">Start</span>
                        <strong>The basics</strong>
                        <span class="reward-for">for the goblins</span>
                    </div>
                    <span class="hint">Goblins stand about, sit, and kick rocks when idle, and think when working.</span>
                    <span class="pill ok">Yours from the start</span>
                </div>
                <RewardPreview :unlock="null" :claimed="false" />
            </li>
            <li v-for="unlock in unlocks" :key="unlock.id" class="reward" :class="`is-${stateOf(unlock)}`">
                <div class="reward-text">
                    <div class="reward-head">
                        <span class="reward-level">Level {{ unlock.level }}</span>
                        <strong>{{ unlock.name }}</strong>
                        <span class="reward-for">{{ unlock.for === 'overlord' ? 'for the overlord' : 'for the goblins' }}</span>
                    </div>
                    <span class="hint" :class="{ 'is-plea': unlock.for === 'overlord' }">{{ unlock.about }}</span>
                    <button
                        v-if="stateOf(unlock) === 'ready'"
                        type="button"
                        class="is-primary"
                        :disabled="claiming"
                        @click="claim(unlock)"
                    >
                        Claim
                    </button>
                    <span v-else-if="stateOf(unlock) === 'locked'" class="pill locked">{{ unlock.level - currentLevel }} to go</span>
                </div>
                <RewardPreview :unlock="unlock" :claimed="stateOf(unlock) === 'claimed'" />
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { unlocks, type Unlock } from '../../../electron/progress/Unlocks.js';
import { claimed, claimReward, currentLevel, rewardsReady } from '../../progress/level.js';
import { inkMarkdown } from '../overlord/inkMarkdown.js';
import RewardPreview from './RewardPreview.vue';

// `said`: he's started saying something (shown above the list).
const emit = defineEmits<{ speaking: [speaking: boolean]; said: [] }>();

const claiming = ref(false);
/** What he's saying about the last thing claimed, written out as he says it. */
const said = ref('');
let sayTimer: number | null = null;

const next = computed(() => unlocks.find((unlock) => unlock.level > currentLevel.value));

function stateOf(unlock: Unlock): 'claimed' | 'ready' | 'locked' {
    if (claimed.value.includes(unlock.id)) {
        return 'claimed';
    }
    return currentLevel.value >= unlock.level ? 'ready' : 'locked';
}

async function claim(unlock: Unlock) {
    claiming.value = true;
    try {
        await claimReward(unlock.id);
        say(unlock.said);
    } finally {
        claiming.value = false;
    }
}

async function claimAll() {
    claiming.value = true;
    const lines: string[] = [];
    try {
        for (const unlock of [...rewardsReady.value]) {
            await claimReward(unlock.id);
            lines.push(unlock.said);
        }
    } finally {
        claiming.value = false;
    }
    say(lines.join('\n\n'));
}

/** Write it out a couple of words at a time, mouth going. */
function say(text: string) {
    stopSaying();
    const words = text.match(/\S+\s*/g) ?? [];
    said.value = '';
    emit('speaking', true);
    emit('said');
    sayTimer = window.setInterval(() => {
        const more = words.splice(0, 2).join('');
        if (!more) {
            stopSaying();
            return;
        }
        said.value += more;
    }, 110);
}

function stopSaying() {
    if (sayTimer !== null) {
        window.clearInterval(sayTimer);
        sayTimer = null;
    }
    emit('speaking', false);
}

onBeforeUnmount(stopSaying);
</script>

<style scoped>
.rewards {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.rewards-said {
    margin: 0;
    padding: 6px 9px;
    border-left: 3px solid var(--ink-faint);
    white-space: pre-line;
}

.rewards-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 9px;
}

.rewards-head .hint {
    margin: 0;
}

.reward {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 6px 6px 6px 9px;
    border: 3px solid var(--ink-faint);
    background: rgba(255, 248, 225, 0.35);
}

.reward.is-ready {
    border-color: #9a6b12;
    background: rgba(242, 207, 107, 0.28);
}

.reward-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
}

/* Still to come: the text dims, the preview stays bright (that's the lure). */
.reward.is-locked .reward-text {
    opacity: 0.72;
}

.reward-head {
    display: flex;
    align-items: baseline;
    gap: 9px;
}

.reward-head strong {
    font-weight: 400;
    font-size: 1.35rem;
}

.reward-level {
    min-width: 5.2em;
    color: #7a5634;
}

.reward-for {
    flex: 1;
    color: #7a5634;
    font-size: 0.95rem;
}

.pill.locked {
    color: #7a5634;
}

/* His own words about why he deserves it. */
.is-plea::before {
    content: '“';
}

.is-plea::after {
    content: '”';
}
</style>
