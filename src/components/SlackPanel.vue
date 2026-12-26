<template>
    <ScrollPanel title="Slack" subtitle="Practice run: nothing is started" placement="center" @close="emit('close')">
        <div class="row between">
            <label class="toggle">
                <input :checked="state.settings.enabled" type="checkbox" @change="setEnabled" />
                Watch my DMs, @mentions and threads
            </label>
            <span class="pill" :class="{ ok: state.health === 'watching', down: state.health === 'trouble' }">{{ healthText }}</span>
        </div>
        <p v-if="state.detail" class="error">{{ state.detail }}</p>
        <div v-for="entry in exposed" :key="entry.id" class="error exposed" role="alert">
            <span>
                {{ where(entry) }}: a message seems to hold a key or password that the filter missed.
                It was sent to the triage model before it was spotted, and has been wiped here.
                Change that key: wiping can't take back what was sent.
            </span>
            <div class="row">
                <button v-for="(url, index) in entry.exposed!.links" :key="url" type="button" @click="openLink(url)">
                    Open in Slack{{ entry.exposed!.links.length > 1 ? ` (${index + 1})` : '' }}
                </button>
                <button type="button" @click="dealtWith(entry)">Dealt with</button>
            </div>
        </div>
        <p v-if="!state.settings.enabled" class="hint">
            Checks Slack every minute through Claude Code's Slack connection, and has a small
            Claude model judge whether each conversation needs work from you. Messages that may
            hold a key or password are held back from the model. It can't post to Slack.
        </p>

        <template v-if="state.settings.enabled || state.cases.length">
            <label>
                Needs work from a score of {{ threshold }}
                <input v-model.number="threshold" class="slider" type="range" min="0" max="100" step="5" @change="saveThreshold" />
            </label>
            <p class="hint">{{ summary }}</p>

            <nav class="row tabs" aria-label="Which conversations">
                <button
                    v-for="tab in tabs"
                    :key="tab.id"
                    type="button"
                    :class="{ 'is-primary': tab.id === shown }"
                    :aria-pressed="tab.id === shown"
                    @click="shown = tab.id"
                >
                    {{ tab.label }} ({{ tab.cases.length }})
                </button>
            </nav>
            <p v-if="!current.cases.length" class="status">{{ current.empty }}</p>
            <ul v-else class="ink-list">
                <li v-for="entry in current.cases" :key="entry.id" class="case">
                    <div class="row between">
                        <strong class="grow">{{ entry.triage?.summary ?? fallbackTitle(entry) }}</strong>
                        <span v-if="entry.triage" class="score" :title="`Score ${entry.triage.score} of 100`">{{ entry.triage.score }}</span>
                    </div>
                    <span class="hint">{{ where(entry) }} · {{ when(entry.updatedAt) }} · {{ stateText(entry) }}</span>
                    <span v-if="entry.triage?.reason">{{ entry.triage.reason }}</span>
                    <ul v-if="open === entry.id" class="messages">
                        <li v-for="message in entry.messages" :key="message.ts">
                            <span class="hint">{{ message.mine ? 'You' : message.from }}:</span>
                            <em v-if="message.withheld"> held back ({{ message.withheld }})</em>
                            <template v-else>{{ ' ' }}{{ message.text || '(no text)' }}</template>
                        </li>
                    </ul>
                    <div class="row">
                        <button type="button" :aria-expanded="open === entry.id" @click="open = open === entry.id ? null : entry.id">
                            {{ open === entry.id ? 'Hide messages' : `Messages (${entry.messages.length})` }}
                        </button>
                        <button v-if="linkOf(entry)" type="button" @click="openInSlack(entry)">Open in Slack</button>
                        <template v-if="entry.triage">
                            <button type="button" :class="{ 'is-primary': entry.verdict?.call === 'right' }" :aria-pressed="entry.verdict?.call === 'right'" @click="judge(entry, 'right')">Right call</button>
                            <button type="button" :class="{ 'is-primary': entry.verdict?.call === 'wrong' }" :aria-pressed="entry.verdict?.call === 'wrong'" @click="judge(entry, 'wrong')">Wrong call</button>
                        </template>
                    </div>
                </li>
            </ul>

            <h4>Did it miss one?</h4>
            <form class="row" @submit.prevent="checkLink">
                <input v-model="link" class="grow" type="text" placeholder="Paste a link to a Slack message" aria-label="Link to a Slack message" spellcheck="false" />
                <button type="submit" :disabled="!link.trim()">Check</button>
            </form>
            <p v-if="linkAnswer" class="status">{{ linkAnswer }}</p>
        </template>
    </ScrollPanel>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SlackVerdict, SlackWatchState } from '../../electron/Api.js';
import ScrollPanel from './scroll/ScrollPanel.vue';

type Entry = SlackWatchState['cases'][number];
type TabId = 'work' | 'not' | 'withheld' | 'waiting';

const props = defineProps<{ state: SlackWatchState }>();
const emit = defineEmits<{ close: [] }>();

const shown = ref<TabId>('work');
const open = ref<string | null>(null);
const link = ref('');
const linkAnswer = ref('');
const threshold = ref(props.state.settings.threshold);
watch(() => props.state.settings.threshold, (value) => {
    threshold.value = value;
});

const exposed = computed(() => props.state.cases.filter((entry) => entry.exposed && !entry.exposed.dealtWith));

const healthText = computed(() => ({
    off: 'Off', starting: 'Starting', watching: 'Watching', trouble: 'Not watching',
}[props.state.health]));

const tabs = computed(() => {
    const having = (...states: Entry['state'][]) => props.state.cases.filter((entry) => states.includes(entry.state));
    return [
        { id: 'work' as const, label: 'Would start', cases: having('would-start', 'would-ask'), empty: 'Nothing has scored high enough to start work.' },
        { id: 'not' as const, label: 'Wouldn\'t', cases: having('not-started', 'same-as'), empty: 'Nothing has been turned down yet.' },
        { id: 'withheld' as const, label: 'Held back', cases: having('withheld'), empty: 'No conversation has been held back whole.' },
        { id: 'waiting' as const, label: 'Waiting', cases: having('waiting', 'failed'), empty: 'Nothing is waiting to be judged.' },
    ];
});
const current = computed(() => tabs.value.find((tab) => tab.id === shown.value)!);

/** How it's doing: the user's opinions, the cost, and how late Slack's search runs. */
const summary = computed(() => {
    const { cases, triagesToday, triagesPerDay, delay, missed } = props.state;
    const right = cases.filter((entry) => entry.verdict?.call === 'right').length;
    const wrong = cases.filter((entry) => entry.verdict?.call === 'wrong').length;
    return [
        right + wrong ? `You agreed with ${right} of ${right + wrong}.` : 'Mark calls right or wrong to see how well it judges.',
        `Judged ${triagesToday} today (limit ${triagesPerDay}).`,
        delay ? `Messages are seen after about ${seconds(delay.typical)}, at most ${seconds(delay.longest)}.` : '',
        missed ? `${missed} missed.` : '',
    ].filter(Boolean).join(' ');
});

function seconds(value: number): string {
    return value < 90 ? `${value}s` : `${Math.round(value / 60)} min`;
}

function where(entry: Entry): string {
    if (entry.kind === 'dm') {
        return `DM with ${entry.messages.find((message) => !message.mine)?.from ?? 'someone'}`;
    }
    return `${entry.channelName.startsWith('#') ? '' : '#'}${entry.channelName}`;
}

function fallbackTitle(entry: Entry): string {
    return entry.state === 'withheld' ? 'May hold a key or password' : 'Not judged yet';
}

function stateText(entry: Entry): string {
    if (entry.judging) {
        return 'being judged';
    }
    switch (entry.state) {
        case 'would-start': return `would start in ${entry.triage!.workspace!.name}`;
        case 'would-ask': return 'would ask you which workspace';
        case 'not-started': return 'wouldn\'t start';
        case 'same-as': {
            const other = props.state.cases.find((each) => each.id === entry.triage!.sameAs);
            return `part of "${other?.triage?.summary ?? 'another case'}"`;
        }
        case 'withheld': return 'only you can read it';
        case 'failed': return 'couldn\'t be judged';
        default: return 'waiting for the conversation to settle';
    }
}

function when(at: number): string {
    const minutes = Math.round((Date.now() - at) / 60000);
    if (minutes < 1) {
        return 'just now';
    }
    return minutes < 60 ? `${minutes} min ago` : new Date(at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

function linkOf(entry: Entry): string {
    return [...entry.messages].reverse().find((message) => message.link)?.link ?? entry.link;
}

function openInSlack(entry: Entry) {
    void window.overlordApp.openExternal(linkOf(entry));
}

function openLink(url: string) {
    void window.overlordApp.openExternal(url);
}

function dealtWith(entry: Entry) {
    void window.overlordApp.slackDealtWith(entry.id);
}

function setEnabled(event: Event) {
    void window.overlordApp.slackConfigure({ enabled: (event.target as HTMLInputElement).checked });
}

function saveThreshold() {
    void window.overlordApp.slackConfigure({ threshold: threshold.value });
}

async function judge(entry: Entry, call: SlackVerdict['call']) {
    await window.overlordApp.slackVerdict(entry.id, entry.verdict?.call === call ? null : call);
}

async function checkLink() {
    try {
        const { result, caseId } = await window.overlordApp.slackCheckLink(link.value);
        linkAnswer.value = {
            case: 'It saw that one. Here it is.',
            seen: 'It saw that one, but didn\'t open a case for it.',
            missed: 'It never saw that one. Noted as missed.',
        }[result];
        if (caseId) {
            const tab = tabs.value.find((each) => each.cases.some((entry) => entry.id === caseId));
            shown.value = tab?.id ?? shown.value;
            open.value = caseId;
        }
    } catch (error) {
        // Electron puts the call's name before the message.
        linkAnswer.value = (error as Error).message.replace(/^.*?Error: /, '');
    }
}
</script>

<style scoped>
.row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 9px;
}

.row.between {
    justify-content: space-between;
    flex-wrap: nowrap;
}

.grow {
    flex: 1 1 0;
    min-width: 0;
}

.exposed {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.slider {
    padding: 0;
    accent-color: var(--wax);
}

.case {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px;
    border: 3px solid var(--ink-faint);
    background: rgba(255, 248, 225, 0.35);
    overflow-wrap: anywhere;
}

.case strong {
    font-weight: 400;
    font-size: 1.4rem;
}

.score {
    font-size: 1.6rem;
    color: var(--wax);
}

.messages {
    margin: 0;
    padding: 6px 9px;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 240px;
    overflow-y: auto;
    white-space: pre-wrap;
    background: rgba(59, 36, 18, 0.07);
}
</style>
