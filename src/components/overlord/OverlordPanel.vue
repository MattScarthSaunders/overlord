<template>
    <div ref="layerEl" class="overlord-layer" @pointerdown="poke" @keydown="poke">
        <div class="backdrop" data-fade @click="emit('close')" />
        <div class="overlord-stage">
            <ScrollPanel
                ref="scrollRef"
                class="overlord-scroll"
                data-fade
                placement="inline"
                title="The Overlord"
                :subtitle="greeting ? 'A new master' : rewardsOpen ? 'Rewards' : hallOpen ? 'The hall of fame' : setupOpen ? (configured ? 'Overlord settings' : 'Raise your overlord') : null"
                @close="emit('close')"
            >
                <template v-if="!greeting" #runes>
                    <RuneButton
                        v-if="busy"
                        icon="stop"
                        label="Stop the overlord"
                        @click="stop"
                    />
                    <RuneButton
                        icon="sparkle"
                        :tone="rewardsReady.length ? 'gold' : 'cyan'"
                        :label="rewardsOpen ? 'Back to the conversation' : 'Rewards'"
                        @click="toggleRewards"
                    />
                    <RuneButton
                        v-if="hasUnlocked('hallOfFame')"
                        icon="trophy"
                        :label="hallOpen ? 'Back to the conversation' : 'The hall of fame'"
                        @click="toggleHall"
                    />
                    <RuneButton
                        v-if="configured"
                        icon="cog"
                        :label="setupOpen ? 'Back to the conversation' : 'Overlord settings'"
                        @click="setupOpen = !setupOpen; rewardsOpen = false; hallOpen = false"
                    />
                    <RuneButton
                        icon="folder"
                        label="Open the overlord's harness folder"
                        @click="openHarness"
                    />
                    <RuneButton
                        v-if="configured && !setupOpen && entries.length"
                        icon="recycle"
                        :tone="confirmingReset ? 'gold' : 'cyan'"
                        label="Start a fresh conversation"
                        :disabled="busy"
                        @click="confirmingReset = !confirmingReset"
                    />
                </template>

                <OverlordGreeting
                    v-if="greeting"
                    @speaking="greetingSpeaking = $event"
                    @grew="settleAtBottom"
                    @done="onGreeted"
                    @open-settings="emit('openSettings')"
                />

                <RewardsList
                    v-else-if="rewardsOpen"
                    @speaking="rewardsSpeaking = $event"
                    @said="scrollRef?.scrollToTop()"
                    @hall="toggleHall"
                />

                <HallOfFameList v-else-if="hallOpen" />

                <OverlordSetupForm
                    v-else-if="setupOpen"
                    :intro="!configured"
                    @saved="onConfigured"
                />

                <template v-else>
                    <div v-if="!entries.length" class="welcome">
                        <p>Hello! What can I help you with?</p>
                        <p class="hint">Just ask in plain words. For example:</p>
                        <ul class="ink-list">
                            <li v-for="example in examples" :key="example">
                                <button type="button" class="ink-row" @click="draft = example">
                                    {{ example }}
                                </button>
                            </li>
                        </ul>
                    </div>
                    <ol class="chat" @click="openLink">
                        <li
                            v-for="entry in entries"
                            :key="entry.id"
                            class="entry"
                            :class="`is-${entry.role}`"
                        >
                            <span v-if="entry.role === 'action'" class="mark" aria-hidden="true">»</span>
                            <!-- eslint-disable-next-line vue/no-v-html -- text is escaped first -->
                            <span v-if="entry.role === 'overlord'" v-html="inkMarkdown(entry.text)" />
                            <span v-else>{{ entry.text }}</span>
                            <span v-if="entry.via" class="via">via {{ entry.via }}</span>
                        </li>
                        <li v-if="busy && !speaking" class="entry is-thinking">
                            Thinking{{ '.'.repeat(dots) }}
                        </li>
                    </ol>
                    <div class="dock">
                    <div v-if="confirmingReset" class="confirm-reset" role="alertdialog">
                        <span>Start a fresh conversation? The overlord will forget this chat.</span>
                        <button type="button" class="is-primary" @click="reset">Start fresh</button>
                        <button type="button" @click="confirmingReset = false">Keep chatting</button>
                    </div>
                    <form class="composer" @submit.prevent="send">
                        <textarea
                            ref="inputEl"
                            v-model="draft"
                            rows="2"
                            placeholder="Ask the overlord…"
                            spellcheck="true"
                            @keydown.enter.exact.prevent="send"
                        />
                        <RuneButton
                            icon="play"
                            tone="gold"
                            label="Send (Enter)"
                            :disabled="busy || !draft.trim()"
                            @click="send"
                        />
                    </form>
                    </div>
                </template>
            </ScrollPanel>
            <OverlordSwing class="overlord-body" :talking="speaking || greetingSpeaking || rewardsSpeaking" :working="busy && !speaking" :idle="idle" :scale="3" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { hasUnlocked, rewardsReady } from '../../progress/level.js';
import HallOfFameList from '../rewards/HallOfFameList.vue';
import RewardsList from '../rewards/RewardsList.vue';
import type { OverlordChatEntry, OverlordConfig, OverlordEvent } from '../../../electron/Api.js';
import RuneButton from '../scroll/RuneButton.vue';
import ScrollPanel from '../scroll/ScrollPanel.vue';
import OverlordSwing from './OverlordSwing.vue';
import { arriveOverlord } from './swingMotion.js';
import { useOverlordSpeaking } from './speaking.js';
import OverlordGreeting from './OverlordGreeting.vue';
import OverlordSetupForm from './OverlordSetupForm.vue';
import { inkMarkdown } from './inkMarkdown.js';

const props = withDefaults(defineProps<{
    /** Asks to show the rewards (the gift box, the gift rune): opens on them, and each new ask goes back to them. */
    rewards?: number;
    /** Asks to show the hall of fame (the trophy rune in the bottom bar), the same way. */
    hall?: number;
}>(), { rewards: 0, hall: 0 });
const emit = defineEmits<{ close: []; openSettings: [] }>();

const examples = [
    'Show me every open thread',
    'Which goblins are busy right now?',
    'Open the newest thread in agent-controller',
    'Turn off Claude workspaces',
];

const layerEl = ref<HTMLElement | null>(null);
const scrollRef = ref<InstanceType<typeof ScrollPanel> | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const entries = ref<OverlordChatEntry[]>([]);
const busy = ref(false);
const configured = ref(true);
const setupOpen = ref(false);
/** First run: he greets the new master and sets things up, instead of chatting. */
const greeting = ref(false);
const greetingSpeaking = ref(false);
const rewardsOpen = ref(props.rewards > 0);
const rewardsSpeaking = ref(false);
const hallOpen = ref(props.hall > 0);

function toggleHall() {
    hallOpen.value = !hallOpen.value;
    rewardsOpen.value = false;
    setupOpen.value = false;
    rewardsSpeaking.value = false;
    void settleAtBottom();
}

watch(() => props.hall, (hall) => {
    if (hall > 0) {
        hallOpen.value = true;
        rewardsOpen.value = false;
        setupOpen.value = false;
        void settleAtBottom();
    }
});

watch(() => props.rewards, (rewards) => {
    if (rewards > 0) {
        rewardsOpen.value = true;
        hallOpen.value = false;
        void settleAtBottom();
    }
});

function toggleRewards() {
    rewardsOpen.value = !rewardsOpen.value;
    hallOpen.value = false;
    setupOpen.value = false;
    rewardsSpeaking.value = false;
    void settleAtBottom();
}
const draft = ref('');
const confirmingReset = ref(false);
const dots = ref(1);
// Nothing happening for a while: he starts swinging his legs, er, swing.
const idle = ref(false);
const idleAfterMs = 6000;
let idleTimer: number | null = null;

function poke() {
    idle.value = false;
    if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
    }
    idleTimer = window.setTimeout(() => {
        idle.value = !busy.value;
    }, idleAfterMs);
}

let unsubscribe: (() => void) | null = null;
let dotsTimer: number | null = null;

/** Text is streaming in right now (vs. thinking or calling tools). */
const { speaking, onEvent: trackSpeaking } = useOverlordSpeaking();

onMounted(async () => {
    if (layerEl.value) {
        void arriveOverlord(layerEl.value);
    }
    poke();
    unsubscribe = window.agentController.onOverlordEvent(onEvent);
    const [config, history, pending] = await Promise.all([
        window.agentController.overlordGetConfig(),
        window.agentController.overlordHistory(),
        window.agentController.onboardingPending(),
    ]);
    greeting.value = pending;
    configured.value = config.configured;
    setupOpen.value = !config.configured;
    entries.value = [...history.entries];
    busy.value = history.busy;
    dotsTimer = window.setInterval(() => {
        dots.value = (dots.value % 3) + 1;
    }, 400);
    await settleAtBottom();
    inputEl.value?.focus();
});

onBeforeUnmount(() => {
    unsubscribe?.();
    if (dotsTimer !== null) {
        window.clearInterval(dotsTimer);
    }
    if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
    }
});

async function onEvent(event: OverlordEvent) {
    trackSpeaking(event);
    poke();
    const follow = scrollRef.value?.isAtBottom() ?? true;
    if (event.type === 'busy') {
        busy.value = event.busy;
    } else if (event.type === 'entry') {
        entries.value.push({ ...event.entry });
    } else if (event.type === 'append') {
        const entry = entries.value.find((candidate) => candidate.id === event.id);
        if (entry) {
            entry.text += event.text;
        }
    } else if (event.type === 'reset') {
        entries.value = [];
    }
    if (follow && !rewardsOpen.value && !hallOpen.value) {
        await settleAtBottom();
    }
}

/** To the newest message; on the rewards, to the top of the list instead. */
async function settleAtBottom() {
    await nextTick();
    if (rewardsOpen.value || hallOpen.value) {
        scrollRef.value?.scrollToTop();
    } else {
        scrollRef.value?.scrollToBottom();
    }
}

async function send() {
    const text = draft.value.trim();
    if (!text || busy.value) {
        return;
    }
    draft.value = '';
    try {
        await window.agentController.overlordSend(text);
    } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        entries.value.push({
            id: `local-${Date.now()}`,
            role: 'error',
            text: message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''),
            at: Date.now(),
        });
        await settleAtBottom();
    }
}

async function stop() {
    await window.agentController.overlordStop();
}

async function reset() {
    confirmingReset.value = false;
    await window.agentController.overlordReset();
    await nextTick();
    inputEl.value?.focus();
}

async function openHarness() {
    await window.agentController.overlordOpenHarness();
}

/**
 * Setup over: off to the camp. Next time he's summoned it's his usual
 * conversation (or his settings, if setup was skipped before he was raised).
 */
function onGreeted() {
    greetingSpeaking.value = false;
    emit('close');
}

async function onConfigured(config: OverlordConfig) {
    configured.value = config.configured;
    setupOpen.value = false;
    await nextTick();
    inputEl.value?.focus();
}

/** Links in his replies open in the user's browser, never in the app. */
function openLink(event: MouseEvent) {
    const link = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a.ink-link');
    if (!link) {
        return;
    }
    event.preventDefault();
    void window.agentController.openExternal(link.getAttribute('href') ?? '');
}
</script>

<style scoped>
.chat :deep(.ink-link) {
    color: #4b2a86;
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
    cursor: pointer;
    overflow-wrap: anywhere;
}

.chat :deep(.ink-link:hover) {
    color: #7b2a17;
}

.overlord-layer {
    position: fixed;
    inset: 0;
    z-index: 60;
}

.backdrop {
    position: absolute;
    inset: 0;
    background: rgba(10, 16, 12, 0.4);
}

.overlord-stage {
    position: absolute;
    top: 9px;
    left: 50%;
    transform: translateX(-50%);
    width: min(1020px, calc(100% - 18px));
    height: min(660px, calc(100% - 18px));
    pointer-events: none;
}

.overlord-scroll {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    left: 222px;
}

/* He swings beside the scroll's lower left corner, hung from above. */
.overlord-body {
    position: absolute;
    z-index: 3;
    left: 0;
    /* His cloak trails off the bottom of the window. */
    bottom: -36px;
    transform: translateY(-100vh);
    filter: drop-shadow(0 6px 0 rgba(0, 0, 0, 0.35));
}

.welcome {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.welcome > p:first-child {
    font-size: 1.6rem;
}

.chat {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
    flex: 1 0 auto;
}

.entry {
    overflow-wrap: anywhere;
}

.entry > span:not(.mark) {
    white-space: pre-wrap;
}

.entry .via {
    display: block;
    margin-top: 3px;
    font-size: 1rem;
    color: #7a5a36;
    text-align: right;
}

.entry.is-user {
    align-self: flex-end;
    max-width: 80%;
    padding: 6px 9px;
    border: 3px solid rgba(59, 36, 18, 0.35);
    background: rgba(255, 248, 225, 0.55);
}

.entry.is-overlord {
    max-width: 92%;
    font-size: 1.35rem;
}

.entry.is-action {
    color: #7a5a36;
    font-size: 1.15rem;
}

.entry.is-action .mark {
    margin-right: 6px;
    color: #5a2d91;
}

.entry.is-error {
    color: #7d2a17;
}

.entry.is-thinking {
    color: #7a5a36;
}

.entry :deep(strong) {
    font-weight: 400;
    color: #5a2d91;
}

.dock {
    position: sticky;
    bottom: -12px;
    display: flex;
    flex-direction: column;
    gap: 9px;
    margin-top: auto;
    padding: 9px 0 12px;
    background: linear-gradient(rgba(234, 215, 164, 0), #ead7a4 9px);
}

.composer {
    display: flex;
    align-items: flex-end;
    gap: 9px;
}

.confirm-reset {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 9px;
    padding: 6px 9px;
    border: 3px dashed rgba(125, 42, 23, 0.6);
    background: rgba(255, 248, 225, 0.6);
}

.confirm-reset > span {
    flex: 1 1 240px;
}

.composer textarea {
    resize: none;
}
</style>
