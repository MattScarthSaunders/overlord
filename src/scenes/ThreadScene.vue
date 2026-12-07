<template>
    <section class="scene">
        <div class="stage-region">
            <Transition :css="false" mode="out-in" @leave="rollAway">
                <ThreadTerminal
                    v-if="terminalThread"
                    :key="terminalThread.id"
                    :thread-id="terminalThread.id"
                    :workspace-path="workspacePath"
                    :title="terminalThread.title"
                    @close="closeTerminal"
                    @open-editor="openThread(terminalThread.id)"
                />
            </Transition>
            <Transition :css="false" @leave="rollAway">
                <ScrollPanel
                    v-if="pileList"
                    class="dead-scroll"
                    placement="inline"
                    :title="pileList.kind === 'dead' ? `${pileList.threads.length} fallen` : `${pileList.threads.length} asleep`"
                    :subtitle="pileList.kind === 'dead' ? 'Click one to open its thread, or bury it for good' : 'Click one to open its thread'"
                    @close="closeDeadList"
                >
                    <p v-if="buryError" class="status bury-error">{{ buryError }}</p>
                    <ul class="ink-list">
                        <li v-for="thread in pileList.threads" :key="thread.id" class="pile-entry">
                            <button
                                type="button"
                                class="ink-row"
                                :class="{ 'is-active': thread.id === selectedThreadId, 'is-holding': holdingId === thread.id }"
                                :style="{ '--hold-ms': `${holdMs}ms` }"
                                :disabled="buryingId === thread.id"
                                @click="onDeadThreadSelect(thread)"
                            >
                                <span v-if="holdingId === thread.id" class="bury-fill" aria-hidden="true" />
                                <span class="name">{{ thread.label }}</span>
                                <span v-if="holdingId === thread.id" class="hint detail is-warning">Keep holding to bury for good…</span>
                                <span v-else-if="buryingId === thread.id" class="hint detail is-warning">Burying…</span>
                                <span v-else class="hint detail">{{ thread.detail }}</span>
                            </button>
                            <RuneButton
                                v-if="pileList.kind === 'dead'"
                                icon="trash"
                                size="small"
                                :tone="holdingId === thread.id ? 'gold' : 'cyan'"
                                label="Hold to bury this thread for good"
                                :disabled="buryingId !== null"
                                @pointerdown.prevent="startHold(thread)"
                                @pointerup="cancelHold"
                                @pointerleave="cancelHold"
                                @pointercancel="cancelHold"
                                @keydown.enter.prevent="startHold(thread)"
                                @keydown.space.prevent="startHold(thread)"
                                @keyup.enter="cancelHold"
                                @keyup.space="cancelHold"
                                @blur="cancelHold"
                            />
                        </li>
                    </ul>
                </ScrollPanel>
            </Transition>
            <div
                ref="scrollEl"
                class="stage-scroller"
                @scroll="onStageScroll"
                @dblclick="camp?.scatter()"
            >
                <div ref="stageEl" class="stage-host" />
            </div>
            <LoadingThrobber :active="loading" label="Loading threads..." />
        </div>
        <!-- Over the bottom bar: the scene sits under it, so the scroll is put
             at the top of the page rather than in here. -->
        <Teleport to="body">
            <FireChoice :offering="offering" @answer="answerOffer" />
            <Transition :css="false" @leave="rollAway">
                <ThreadFinderPanel
                    v-if="finderOpen"
                    :workspace-id="workspaceId"
                    :workspace-label="workspaceLabel"
                    @close="finderOpen = false"
                    @restored="onThreadRestored"
                />
            </Transition>
        </Teleport>
    </section>
</template>

<script setup lang="ts">
import ScrollPanel from '../components/scroll/ScrollPanel.vue';
import RuneButton from '../components/scroll/RuneButton.vue';
import { rollAway } from '../components/scroll/scrollMotion.js';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CampLife, fanFromFire, fireInStage } from '../characters/CampLife.js';
import { GoblinGrab } from '../characters/GoblinGrab.js';
import FireChoice from '../components/FireChoice.vue';
import { useFireOffer } from '../composables/useFireOffer.js';
import { GraveyardLayer } from '../characters/GraveyardLayer.js';
import { CharacterStage, type StageItem } from '../characters/CharacterStage.js';
import type {
    CharacterEntity,
    FacePersonality,
    PileThread,
} from '../characters/types.js';
import LoadingThrobber from '../components/LoadingThrobber.vue';
import ThreadFinderPanel from '../components/ThreadFinderPanel.vue';
import ThreadTerminal from '../components/ThreadTerminal.vue';
import { noteThreadActivity } from '../characters/WaveAck.js';
import { useLiveRefresh } from '../composables/useLiveRefresh.js';
import { nameFromSeed } from '../../electron/personality/names.js';
import { setParallaxScroll } from '../forest/parallaxScroll.js';
import { useDragScroll } from '../composables/useDragScroll.js';
import { setBackdropBanner, setBackdropFire } from '../forest/backdropFire.js';
import { bandProvider } from '../../electron/adapters/types.js';
import { campfireModeForCounts } from '../assets/campfire/CampfireSheet.js';

const props = defineProps<{
    workspaceId: string;
    workspaceLabel: string;
    workspacePath: string;
    /** Open this thread's terminal on mount (e.g. one just started from New thread). */
    initialThreadId?: string | null;
    initialThreadTitle?: string | null;
}>();

const emit = defineEmits<{
    back: [];
    /** The thread whose terminal scroll is open (null when closed). */
    terminalChange: [threadId: string | null];
}>();

const scrollEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const loading = ref(true);
const finderOpen = ref(false);
/** The list opened from the graveyard or the sleeping heap. */
const pileList = ref<{ kind: 'dead' | 'sleeping'; threads: PileThread[] } | null>(null);
const deadPileThreads = ref<PileThread[]>([]);
const sleepingThreads = ref<PileThread[]>([]);
// Burying from the list of the fallen: press and hold a row's stone while
// the row fills; let go early and nothing happens. One at a time.
const holdMs = 1200;
const holdingId = ref<string | null>(null);
const buryingId = ref<string | null>(null);
const buryError = ref<string | null>(null);
let holdTimer: ReturnType<typeof setTimeout> | null = null;
const personality = ref<FacePersonality | null>(null);
// The thread whose agent is shown in the embedded terminal panel.
const terminalThread = ref<{ id: string; title: string } | null>(null);
const selected = ref<CharacterEntity | null>(null);
const selectedThreadId = ref<string | null>(null);
let stage: CharacterStage | null = null;
// Idle goblins huddling at the fire, running off and creeping back.
let camp: CampLife | null = null;
// The dead, as headstones among the trees.
let graveyard: GraveyardLayer | null = null;
// Goblins picked up by the scruff and dropped.
let grab: GoblinGrab | null = null;
const live = useLiveRefresh(() => refresh(false));

onMounted(async () => {
    if (props.initialThreadId) {
        openTerminal(
            props.initialThreadId,
            nameFromSeed(props.initialThreadId),
            props.initialThreadTitle ?? 'New thread',
        );
    }
    await setupStage();
    live.start();
});

watch(
    () => props.workspaceId,
    async () => {
        closeTerminal();
        selected.value = null;
        selectedThreadId.value = null;
        pileList.value = null;
        await refresh();
    },
);

onBeforeUnmount(() => {
    cancelHold();
    live.stop();
    setParallaxScroll(0);
    setBackdropFire(null);
    setBackdropBanner(null);
    grab?.destroy();
    camp?.destroy();
    graveyard?.destroy();
    stage?.destroy();
});

// Drag (and flick) the scene to scroll it; also feeds the backdrop's parallax.
const dragScroll = useDragScroll(scrollEl, stageEl);

function onStageScroll() {
    dragScroll.onScroll();
}

async function setupStage() {
    await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
    });
    if (!stageEl.value) {
        return;
    }
    grab?.destroy();
    camp?.destroy();
    graveyard?.destroy();
    stage?.destroy();
    if (scrollEl.value) {
        scrollEl.value.scrollLeft = 0;
    }
    setParallaxScroll(0);
    stage = new CharacterStage(stageEl.value);
    camp = new CampLife(stage);
    const grabRoot = stage.element;
    grab = new GoblinGrab(stage, camp, {
        // A horde has a banner, not a fire.
        fire: () => (bandProvider(props.workspaceId) ? null : fireInStage(grabRoot)),
        offer: offerToFire,
        // Dead now: off to the graveyard.
        burned: () => void refresh(false),
    });
    graveyard = new GraveyardLayer(stage.element, openGraveyard);
    // The goblins' row fans out from the fire, nearest first.
    const stageRoot = stage.element;
    stage.setFanFrom(() => fanFromFire(stageRoot));
    stage.setHandlers({
        onSelect(entity) {
            onCharacterSelect(entity);
        },
        onRelayout() {
            camp?.reflow();
            graveyard?.reflow();
        },
    });
    await refresh();
}

/** The graveyard or the sleeping heap: list who's there (or open the only one). */
function openPile(kind: 'dead' | 'sleeping', pile: PileThread[]) {
    cancelHold();
    buryError.value = null;
    // A lone sleeper just wakes; the graveyard always lists its dead, so even
    // the last of them can be buried.
    if (kind === 'sleeping' && pile.length === 1) {
        const only = pile[0]!;
        pileList.value = null;
        openTerminal(only.id, only.label, only.detail);
        return;
    }
    closeTerminal();
    pileList.value = { kind, threads: pile };
}

function openGraveyard() {
    selected.value = null;
    openPile('dead', deadPileThreads.value);
}

function onCharacterSelect(entity: CharacterEntity) {
    selected.value = entity;
    if (entity.kind === 'sleepHuddle') {
        openPile('sleeping', entity.pileThreads ?? []);
        return;
    }
    pileList.value = null;
    // Sat at the fire: it runs back to its own spot as its thread opens.
    if (camp?.atFire(entity.id)) {
        camp.callHome(entity.id);
    }
    openTerminal(entity.id, entity.label, entity.detail ?? null);
}

function openTerminal(threadId: string, goblinName: string, threadName: string | null) {
    selectedThreadId.value = threadId;
    terminalThread.value = {
        id: threadId,
        title: threadName ? `${goblinName} · ${threadName}` : goblinName,
    };
    emit('terminalChange', threadId);
}

function closeTerminal() {
    terminalThread.value = null;
    selectedThreadId.value = null;
    emit('terminalChange', null);
}

// Asked to open a thread while already showing this workspace (the overlord).
watch(() => props.initialThreadId, (threadId) => {
    if (threadId && threadId !== terminalThread.value?.id) {
        openTerminal(threadId, nameFromSeed(threadId), props.initialThreadTitle ?? null);
    }
});

function closeDeadList() {
    cancelHold();
    pileList.value = null;
}

function startHold(thread: PileThread) {
    // A held key repeats: the hold already under way carries on.
    if (buryingId.value || holdingId.value === thread.id) {
        return;
    }
    cancelHold();
    buryError.value = null;
    holdingId.value = thread.id;
    holdTimer = setTimeout(() => {
        holdTimer = null;
        holdingId.value = null;
        void bury(thread);
    }, holdMs);
}

function cancelHold() {
    if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
    }
    holdingId.value = null;
}

async function bury(thread: PileThread) {
    buryingId.value = thread.id;
    try {
        const result = await window.overlordApp.buryThread(props.workspaceId, thread.id);
        if (!result.buried) {
            buryError.value = result.reason;
            return;
        }
        if (terminalThread.value?.id === thread.id) {
            closeTerminal();
        }
        // Its ghost rises from one of the graves, which then sinks away.
        graveyard?.releaseGhost();
        await refresh(false);
    } catch (error) {
        buryError.value = error instanceof Error ? error.message : String(error);
    } finally {
        buryingId.value = null;
    }
}

function onDeadThreadSelect(thread: PileThread) {
    // The terminal panel takes the stage's full width; the list makes way.
    pileList.value = null;
    openTerminal(thread.id, thread.label, thread.detail);
}

// A goblin dropped over the fire: save it, or kill its thread off.
const { offering, offer: offerToFire, answer: answerOffer } = useFireOffer({
    kill: (id) => window.overlordApp.killThread(props.workspaceId, id),
    killed(id) {
        if (terminalThread.value?.id === id) {
            closeTerminal();
        }
    },
});

async function refresh(showLoading = true) {
    if (!stage) {
        return;
    }
    if (showLoading) {
        loading.value = true;
    }
    if (!personality.value) {
        personality.value = await window.overlordApp.getPersonality(props.workspaceId);
    }
    const listed = await window.overlordApp.listThreads(props.workspaceId);
    const counts = {
        active: 0,
        thinking: 0,
        idle: 0,
        sleeping: 0,
        dead: 0,
    };
    for (const thread of listed) {
        noteThreadActivity(thread.id, props.workspaceId, thread.activity);
        counts[thread.activity] += 1;
    }
    const fireMode = campfireModeForCounts(counts);
    const living: StageItem[] = [];
    const sleeping: StageItem[] = [];
    const dead: StageItem[] = [];
    for (const thread of listed) {
        const entry = {
            entity: {
                id: thread.id,
                kind: 'thread' as const,
                label: nameFromSeed(thread.id),
                detail: thread.name,
                personalityId: props.workspaceId,
                thought: null,
                workspacePath: props.workspacePath,
                activity: thread.activity,
                open: true,
            },
            personality: personality.value!,
        };
        if (thread.activity === 'dead') {
            dead.push(entry);
        } else if (thread.activity === 'sleeping') {
            sleeping.push(entry);
        } else {
            living.push(entry);
        }
    }
    const toPile = (entries: StageItem[]) => entries.map((entry) => ({
        id: entry.entity.id,
        label: entry.entity.label,
        detail: entry.entity.detail ?? entry.entity.label,
    }));
    // Awake goblins first, so they stand nearest the fire as the row fans
    // out from it; the idle ones (huddled at the fire) have their spots
    // further out.
    const awakeFirst = [
        ...living.filter((entry) => entry.entity.activity !== 'idle'),
        ...living.filter((entry) => entry.entity.activity === 'idle'),
    ];
    const items: StageItem[] = [...awakeFirst];
    // Sleepers lie in one heap by the fire, off the row.
    const sleepHeapId = `${props.workspaceId}::sleep-heap`;
    sleepingThreads.value = toPile(sleeping);
    if (sleeping.length > 0) {
        const only = sleepingThreads.value[0]!;
        items.push({
            floating: true,
            entity: {
                id: sleepHeapId,
                kind: 'sleepHuddle',
                label: sleeping.length === 1 ? only.label : `${sleeping.length} asleep`,
                detail: sleeping.length === 1 ? only.detail : undefined,
                personalityId: props.workspaceId,
                thought: null,
                workspacePath: props.workspacePath,
                activity: 'sleeping',
                open: true,
                pileThreads: sleepingThreads.value,
            },
            personality: personality.value!,
        });
    }
    // The dead lie in the graveyard behind the fire (not on the row).
    deadPileThreads.value = toPile(dead);
    graveyard?.setDead(dead.length);
    // Keep an open list in step with who's there now.
    if (pileList.value) {
        const kind = pileList.value.kind;
        const threads = kind === 'dead' ? deadPileThreads.value : sleepingThreads.value;
        pileList.value = threads.length > (kind === 'dead' ? 0 : 1) ? { kind, threads } : null;
    }
    if (stage) {
        await stage.setCharacters(items, 'thoughts');
        camp?.setGoblins(
            living.map((entry) => ({ id: entry.entity.id, activity: entry.entity.activity ?? 'idle' })),
            sleeping.length > 0 ? sleepHeapId : null,
        );
        // The workspace's campfire burns in the background behind its goblins;
        // a horde's banner stands there instead (its goblins still gather
        // round it), and the fire's mode only sets the evening's mood.
        const horde = bandProvider(props.workspaceId);
        camp?.setHasFire(!horde);
        setBackdropBanner(horde);
        setBackdropFire(fireMode);
    }
    loading.value = false;
}

async function openThread(threadId: string) {
    await window.overlordApp.openThread(threadId, props.workspacePath);
}

async function goToWorkspace() {
    await window.overlordApp.openWorkspace(props.workspacePath);
}

function openFinder() {
    finderOpen.value = true;
}

async function onThreadRestored() {
    await refresh();
}

defineExpose({
    openFinder,
    goToWorkspace,
    refresh: () => refresh(false),
});
</script>

<style scoped>
.scene {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.stage-region {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.dead-scroll {
    position: absolute;
    z-index: 45;
    top: 0;
    right: 6px;
    width: min(408px, 46%);
    height: min(480px, calc(100% - 12px));
}

.dead-scroll .pile-entry {
    display: flex;
    align-items: center;
    gap: 6px;
}

.dead-scroll .pile-entry .ink-row {
    flex: 1;
    min-width: 0;
}

.dead-scroll .pile-entry .rune-button {
    flex: none;
}

.dead-scroll .pile-entry .ink-row {
    position: relative;
    overflow: hidden;
}

/* Fills the row from the left while the stone is held; full means buried. */
.dead-scroll .bury-fill {
    position: absolute;
    inset: 0;
    background: rgba(140, 32, 24, 0.28);
    transform-origin: left;
    transform: scaleX(0);
    animation: bury-fill var(--hold-ms) linear forwards;
    pointer-events: none;
}

.dead-scroll .ink-row.is-holding {
    border-color: var(--wax);
}

@keyframes bury-fill {
    to {
        transform: scaleX(1);
    }
}

.dead-scroll .is-warning {
    color: var(--wax);
}

.dead-scroll .bury-error {
    margin: 0 0 8px;
    color: var(--wax);
}

.dead-scroll .ink-row.is-active {
    border-color: #3b2412;
}

.dead-scroll .name,
.dead-scroll .detail {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}


.stage-scroller {
    flex: 1;
    min-height: 0;
}

.stage-host {
    height: 100%;
}
</style>
