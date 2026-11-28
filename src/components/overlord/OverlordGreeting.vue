<template>
    <div class="greeting" @pointerdown="hurry = true">
        <!-- What he says, written out as he says it. -->
        <ol class="chat">
            <li v-for="line in lines" :key="line.id" class="entry is-overlord">
                <!-- eslint-disable-next-line vue/no-v-html -- text is escaped first -->
                <span v-html="inkMarkdown(line.shown)" />
            </li>
        </ol>

        <!-- 1. The greeting: one button continues. -->
        <div v-if="stage === 'greet' && !talking" class="reply">
            <button type="button" class="is-primary" @click="showFindings">
                Show me what they've found
            </button>
        </div>

        <!-- 2. The goblins at work. -->
        <ul v-if="stage === 'checking'" class="sniffing" aria-live="polite">
            <li v-for="(step, index) in sniffSteps.slice(0, sniffShown)" :key="step">
                <span>{{ step }}</span>
                <span v-if="index < sniffShown - 1 || setup" class="pill ok">done</span>
                <span v-else class="working">{{ '.'.repeat(dots) }}</span>
            </li>
        </ul>

        <!-- 3. What was found, what's needed, and the fixes. -->
        <template v-if="stage === 'basics' && setup && !talking">
            <ul class="ink-list checklist">
                <li v-for="item in checklist" :key="item.id" class="check-row">
                    <div class="check-head">
                        <strong>{{ item.label }}</strong>
                        <span class="pill" :class="item.tone">{{ item.status }}</span>
                    </div>
                    <span class="hint">{{ item.detail }}</span>
                    <div v-if="item.actions.length" class="check-actions">
                        <button
                            v-for="action in item.actions"
                            :key="action.id"
                            type="button"
                            @click="run(action.id)"
                        >
                            {{ action.label }}
                        </button>
                    </div>
                </li>
            </ul>
            <p v-if="ranInTerminal" class="hint">
                Finish in the Terminal window, then come back here: I'll look again
                when you do.
            </p>
            <div class="row">
                <button type="button" :disabled="rechecking" @click="recheck()">
                    {{ rechecking ? 'Looking…' : 'Check again' }}
                </button>
                <span class="hint">You need Claude Code or the Cursor agent, logged in. The rest can wait.</span>
            </div>

            <section v-if="readyProviders.length" class="power">
                <h4>Who powers your overlord?</h4>
                <div class="providers">
                    <button
                        v-for="option in readyProviders"
                        :key="option.id"
                        type="button"
                        class="ink-row provider"
                        :class="{ 'is-chosen': provider === option.id }"
                        @click="provider = option.id"
                    >
                        <span>{{ option.label }}</span>
                        <span class="hint">Runs <code>{{ option.command }}</code> with a small, fast model</span>
                    </button>
                </div>
                <div class="row">
                    <button type="button" class="is-primary" :disabled="raising" @click="raise">
                        {{ raising ? 'Rising…' : 'Raise the overlord' }}
                    </button>
                </div>
            </section>
            <p v-if="error" class="error">{{ error }}</p>
        </template>

        <!-- 4. Done: to the camp, or the optional extras. -->
        <div v-if="stage === 'raised' && !talking" class="reply">
            <button type="button" class="is-primary" @click="emit('done')">To the camp</button>
            <button type="button" @click="toAdvanced">Advanced setup</button>
        </div>

        <!-- 5. Advanced: every part optional. -->
        <template v-if="stage === 'advanced' && !talking">
            <section class="extra">
                <h4>Usage orbs</h4>
                <p class="hint">
                    Orbs in the bottom bar showing how much of your Claude and Cursor
                    limits you've used. Each reads that tool's login from your macOS
                    keychain and sends it only to its own maker, so macOS will ask you
                    to allow it.
                </p>
                <label class="toggle">
                    <input v-model="usageClaude" type="checkbox" :disabled="!setup?.claude.loggedIn" @change="saveExtras" />
                    Show Claude usage
                </label>
                <label class="toggle">
                    <input v-model="usageCursor" type="checkbox" :disabled="!setup?.cursor.loggedIn" @change="saveExtras" />
                    Show Cursor usage
                </label>
            </section>

            <section class="extra">
                <h4>Browser</h4>
                <label>
                    Links open in
                    <select v-model="preferredBrowser" @change="saveExtras">
                        <option
                            v-for="browser in browsers"
                            :key="browser.id"
                            :value="browser.id === 'default' ? '' : browser.id"
                        >
                            {{ browser.label }}
                        </option>
                    </select>
                </label>
            </section>

            <section class="extra">
                <h4>Your overlord</h4>
                <p class="hint">Which model I think with, and what I can reach beyond this app.</p>
                <OverlordSetupForm v-if="tuningOverlord" @saved="tuningOverlord = false" />
                <div v-else class="row">
                    <button type="button" @click="tuningOverlord = true">Change model and reach</button>
                </div>
            </section>

            <section class="extra">
                <h4>Everything else</h4>
                <p class="hint">
                    Where your Claude and Cursor history lives, access tokens for other
                    MCP clients, and the Igor local server are all in Settings.
                </p>
                <div class="row">
                    <button type="button" @click="emit('openSettings')">Open Settings</button>
                </div>
            </section>

            <div class="reply">
                <button type="button" class="is-primary" @click="emit('done')">That'll do</button>
            </div>
        </template>

        <div v-if="stage === 'greet' || stage === 'basics'" class="skip">
            <button type="button" class="link" @click="skip">Skip setup</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { BrowserOption, OverlordProvider, SetupAction, SetupCheck } from '../../../electron/Api.js';
import OverlordSetupForm from './OverlordSetupForm.vue';
import { inkMarkdown } from './inkMarkdown.js';

/**
 * The overlord's first-run greeting, on his scroll: he welcomes the new
 * master, shows what the goblins found on this machine, offers the fixes, and
 * is raised (given a provider). Then, if wanted, the optional extras.
 */
const emit = defineEmits<{
    /** Setup over (finished or skipped): he rolls his scroll away. */
    done: [];
    /** He's mouthing words right now. */
    speaking: [speaking: boolean];
    /** Content grew: keep the bottom in view. */
    grew: [];
    openSettings: [];
}>();

type Stage = 'greet' | 'checking' | 'basics' | 'raised' | 'advanced';
type Line = { id: number; text: string; shown: string };

const stage = ref<Stage>('greet');
const lines = ref<Line[]>([]);
/**
 * He's partway through something he has to say, perhaps several lines: the
 * buttons wait until he's done (not just the current line, or they'd flash
 * on and off between lines).
 */
const talking = ref(true); // He opens with his greeting.
/** A click while he talks: finish the sentence at once. */
const hurry = ref(false);
const setup = ref<SetupCheck | null>(null);
const rechecking = ref(false);
const ranInTerminal = ref(false);
const provider = ref<OverlordProvider>('claude');
const raising = ref(false);
const error = ref('');
const dots = ref(1);
const sniffShown = ref(0);
const tuningOverlord = ref(false);
const usageClaude = ref(false);
const usageCursor = ref(false);
const preferredBrowser = ref('');
const browsers = ref<BrowserOption[]>([]);

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let pending: Promise<SetupCheck> | null = null;
let dotsTimer: number | null = null;
let nextLineId = 1;

const sniffSteps = [
    'Sniffing out Claude Code',
    'Asking whether Claude knows who you are',
    'Sniffing out the Cursor agent',
    'Asking whether Cursor knows who you are',
    'Rummaging for an editor (Cursor or VS Code)',
    'Counting the camps you\'ve already pitched',
];

const providerOptions: Array<{ id: OverlordProvider; label: string; command: string }> = [
    { id: 'claude', label: 'Claude Code', command: 'claude' },
    { id: 'cursor', label: 'Cursor agent', command: 'cursor-agent' },
];

const readyProviders = computed(() => providerOptions.filter((option) => (
    option.id === 'claude' ? setup.value?.claude.loggedIn : setup.value?.cursor.loggedIn
)));

type CheckItem = {
    id: string;
    label: string;
    status: string;
    tone: 'ok' | 'down' | 'meh';
    detail: string;
    actions: Array<{ id: SetupAction; label: string }>;
};

function agentItem(
    id: 'claude' | 'cursor',
    label: string,
    state: { installed: boolean; loggedIn: boolean },
): CheckItem {
    const otherReady = id === 'claude' ? setup.value?.cursor.loggedIn : setup.value?.claude.loggedIn;
    if (state.loggedIn) {
        return { id, label, status: 'ready', tone: 'ok', detail: 'Installed and logged in.', actions: [] };
    }
    if (state.installed) {
        return {
            id,
            label,
            status: 'logged out',
            tone: otherReady ? 'meh' : 'down',
            detail: 'Installed, but not logged in.',
            actions: [{ id: `login-${id}`, label: 'Log in' }],
        };
    }
    return {
        id,
        label,
        status: 'missing',
        tone: otherReady ? 'meh' : 'down',
        detail: otherReady ? 'Not installed. Optional: one agent is enough.' : 'Not installed.',
        actions: [{ id: `install-${id}`, label: 'Install' }],
    };
}

const checklist = computed<CheckItem[]>(() => {
    const found = setup.value;
    if (!found) {
        return [];
    }
    const editors = [found.editors.cursor && 'Cursor', found.editors.vscode && 'VS Code'].filter(Boolean);
    return [
        agentItem('claude', 'Claude Code', found.claude),
        agentItem('cursor', 'Cursor agent', found.cursor),
        editors.length
            ? { id: 'editor', label: 'Editor', status: 'ready', tone: 'ok', detail: `${editors.join(' and ')} found.`, actions: [] }
            : {
                id: 'editor',
                label: 'Editor',
                status: 'missing',
                tone: 'meh',
                detail: 'Neither Cursor nor VS Code found. Needed to open new workspaces.',
                actions: [
                    { id: 'download-cursor', label: 'Get Cursor' },
                    { id: 'download-vscode', label: 'Get VS Code' },
                ],
            },
        found.workspaces
            ? {
                id: 'camps',
                label: 'Camps',
                status: `${found.workspaces}`,
                tone: 'ok',
                detail: `${found.workspaces} workspace${found.workspaces === 1 ? '' : 's'} from your Claude and Cursor history.`,
                actions: [],
            }
            : {
                id: 'camps',
                label: 'Camps',
                status: 'none yet',
                tone: 'meh',
                detail: 'No workspaces yet. You\'ll pitch your first with the + rune.',
                actions: [],
            },
    ];
});

onMounted(async () => {
    // The goblins set off at once; he talks while they sniff.
    pending = window.agentController.checkSetup();
    dotsTimer = window.setInterval(() => {
        dots.value = (dots.value % 3) + 1;
    }, 400);
    window.addEventListener('focus', onFocus);
    await speech(async () => {
        await say('Ah. **At last.** A new master!');
        await say(
            'I\'ve been dangling here for ages, waiting for someone to come along and take charge '
            + 'of all this chaos. Goblins everywhere, threads in a tangle, and nobody in charge. '
            + 'It\'s a disgrace. A disgrace, I tell you.',
        );
        await say(
            'Never mind. I\'ve already sent the goblins sniffing round your machine to see if '
            + 'we\'ve got everything we need to get started.',
        );
    });
});

onBeforeUnmount(() => {
    if (dotsTimer !== null) {
        window.clearInterval(dotsTimer);
    }
    window.removeEventListener('focus', onFocus);
});

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Hold back the buttons until all of it has been said. */
async function speech(lines: () => Promise<void>) {
    talking.value = true;
    try {
        await lines();
    } finally {
        talking.value = false;
    }
}

/** Write a line out as he says it (a click hurries him). */
async function say(text: string, follow = true) {
    const line = reactive<Line>({ id: nextLineId++, text, shown: '' });
    lines.value.push(line);
    hurry.value = false;
    emit('speaking', true);
    if (reducedMotion) {
        line.shown = text;
    } else {
        for (let index = 0; index < text.length && !hurry.value; index += 2) {
            line.shown = text.slice(0, index + 2);
            if (follow && index % 24 === 0) {
                emit('grew');
            }
            await sleep(16);
        }
        line.shown = text;
    }
    emit('speaking', false);
    await nextTick();
    if (follow) {
        emit('grew');
    }
    await sleep(reducedMotion ? 0 : 260);
}

async function showFindings() {
    stage.value = 'checking';
    await say('Right. Let\'s see what they\'ve dug up…');
    // One line at a time, however fast the checks come back.
    for (let shown = 1; shown <= sniffSteps.length; shown += 1) {
        sniffShown.value = shown;
        emit('grew');
        await sleep(reducedMotion ? 0 : 520);
    }
    setup.value = await pending!;
    await sleep(reducedMotion ? 0 : 400);
    choosePreferred();
    lines.value = [];
    await speech(async () => {
        stage.value = 'basics';
        await say(verdict());
    });
}

function verdict(): string {
    const found = setup.value!;
    if (found.claude.loggedIn && found.cursor.loggedIn) {
        return 'Well, well. **Both** Claude and Cursor, ready and willing. Not bad at all. '
            + 'All that\'s left is to choose who powers me.';
    }
    if (found.claude.loggedIn || found.cursor.loggedIn) {
        return 'Not bad. One agent ready to go, which is all we really need. '
            + 'The rest is up to you. Then choose who powers me.';
    }
    if (found.claude.installed || found.cursor.installed) {
        return 'Hm. The tools are here, but nobody\'s logged in. Log in to one, '
            + 'and I\'ll check again when you\'re back.';
    }
    return 'Hm. Not a single agent on the premises. We need **Claude Code** or the '
        + '**Cursor agent** before the goblins can do any work. Install one, and I\'ll '
        + 'look again.';
}

function choosePreferred() {
    const ready = readyProviders.value.map((option) => option.id);
    if (ready.length && !ready.includes(provider.value)) {
        provider.value = ready[0]!;
    }
}

async function recheck(quiet = false) {
    if (rechecking.value) {
        return;
    }
    rechecking.value = true;
    const before = readyProviders.value.length;
    try {
        setup.value = await window.agentController.checkSetup();
        choosePreferred();
        if (!quiet || readyProviders.value.length !== before) {
            ranInTerminal.value = false;
        }
        if (!before && readyProviders.value.length) {
            lines.value = [];
            await say(verdict());
        }
    } finally {
        rechecking.value = false;
    }
}

/** Back from Terminal (or a download page): look again. */
function onFocus() {
    if (stage.value === 'basics' && ranInTerminal.value) {
        void recheck(true);
    }
}

async function run(action: SetupAction) {
    error.value = '';
    try {
        await window.agentController.runSetupAction(action);
        ranInTerminal.value = !action.startsWith('download');
    } catch (caught) {
        error.value = message(caught);
    }
}

async function raise() {
    raising.value = true;
    error.value = '';
    try {
        await window.agentController.overlordConfigure(
            provider.value,
            provider.value === 'claude' ? 'haiku' : 'auto',
            'full',
        );
        await window.agentController.finishOnboarding();
        lines.value = [];
        await speech(async () => {
            stage.value = 'raised';
            await say(
                'I am **raised**! Splendid. The camp is yours now, master. Well, ours. Mostly mine. '
                + 'Pull my rope whenever you want something done, and I\'ll get the goblins on it.',
            );
            await say(
                'That\'s all we need. There are a few optional extras, if you\'re the fussy sort.',
            );
        });
    } catch (caught) {
        error.value = message(caught);
    } finally {
        raising.value = false;
    }
}

async function toAdvanced() {
    const [settings, options] = await Promise.all([
        window.agentController.getSettings(),
        window.agentController.listBrowsers(),
    ]);
    usageClaude.value = settings.usageClaude;
    usageCursor.value = settings.usageCursor;
    preferredBrowser.value = settings.preferredBrowser ?? '';
    browsers.value = options;
    lines.value = [];
    talking.value = true;
    stage.value = 'advanced';
    // From the top: what he says, then the extras in order.
    await speech(() => say('The extras. Every one of them optional; take what you like.', false));
}

async function saveExtras() {
    const settings = await window.agentController.getSettings();
    await window.agentController.saveSettings({
        ...settings,
        usageClaude: usageClaude.value,
        usageCursor: usageCursor.value,
        preferredBrowser: preferredBrowser.value || null,
    });
}

async function skip() {
    await window.agentController.finishOnboarding();
    emit('done');
}

function message(caught: unknown): string {
    const text = caught instanceof Error ? caught.message : String(caught);
    return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
</script>

<style scoped>
.greeting {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.chat {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.entry {
    max-width: 92%;
    font-size: 1.35rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.entry :deep(strong) {
    font-weight: 400;
    color: #5a2d91;
}

.reply,
.row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 9px;
}

.sniffing {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: #7a5a36;
}

.sniffing li {
    display: flex;
    align-items: center;
    gap: 9px;
    animation: sniff-in 260ms ease-out both;
}

.working {
    width: 2ch;
}

@keyframes sniff-in {
    from {
        opacity: 0;
        translate: -12px 0;
    }
}

.check-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px 9px;
    border: 3px solid var(--ink-faint);
    background: rgba(255, 248, 225, 0.35);
}

.check-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 9px;
}

.check-head strong {
    font-weight: 400;
    font-size: 1.35rem;
}

.check-actions {
    display: flex;
    gap: 9px;
    margin-top: 3px;
}

.pill.meh {
    color: #9a6b12;
}

.power {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.providers {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 9px;
}

.provider {
    padding: 9px 12px;
}

.provider > span:first-child {
    font-size: 1.45rem;
}

.provider.is-chosen {
    border-color: #7d2a17;
    background: rgba(125, 42, 23, 0.12);
}

.extra {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-bottom: 9px;
    border-bottom: 3px dashed var(--ink-faint);
}

.skip {
    margin-top: auto;
    display: flex;
    justify-content: flex-end;
}

.parchment .link,
button.link {
    border: none;
    background: none;
    box-shadow: none;
    padding: 0;
    min-height: 0;
    color: #7a5a36;
    text-decoration: underline;
    text-underline-offset: 3px;
}
</style>
