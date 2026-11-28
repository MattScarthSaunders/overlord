<template>
    <Transition :css="false" @leave="rollAway">
        <ScrollPanel
            v-if="visible"
            class="summary-scroll"
            :class="{ 'is-peek': peek }"
            placement="inline"
            :closable="!peek"
            :title="title"
            :subtitle="feed ? null : hobbyNote || null"
            @close="emit('close')"
        >
            <template #runes>
                <RuneButton
                    v-if="actionLabel"
                    :icon="actionIcon"
                    tone="gold"
                    :label="actionLabel"
                    @click="emit('action')"
                />
            </template>
            <template v-if="feed">
                <div v-if="feed.entries.length" class="feed">
                    <article
                        v-for="entry in feed.entries"
                        :key="entry.id"
                        class="entry"
                        :class="`is-${entry.role}`"
                    >
                        <span class="role">{{ entry.role === 'user' ? 'You' : 'Agent' }}</span>
                        <p v-if="entry.text">{{ truncate(entry.text, 180) }}</p>
                        <ul v-if="entry.steps.length" class="steps">
                            <li v-for="(step, index) in entry.steps" :key="`${entry.id}-${index}`">
                                <span class="step-name">{{ step.name }}</span>
                                <span v-if="step.detail" class="hint">{{ step.detail }}</span>
                            </li>
                        </ul>
                    </article>
                </div>
                <p v-else class="status">No transcript yet</p>
            </template>
            <template v-else-if="summary">
                <h4>Threads awake</h4>
                <ul v-if="summary.threads.length" class="threads">
                    <li v-for="thread in summary.threads" :key="thread.id">
                        <span class="pill" :class="thread.activity === 'active' ? 'ok' : 'idle'">{{ thread.activity }}</span>
                        <span class="thread-name">{{ thread.name }}</span>
                        <span class="hint message">{{ truncate(thread.lastMessage, 96) }}</span>
                    </li>
                </ul>
                <p v-else class="status">No active or idle threads</p>
            </template>
            <p v-else class="status">Loading summary...</p>
        </ScrollPanel>
    </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ThreadFeed, WorkspaceHoverSummary } from '../../electron/Api.js';
import RuneButton from './scroll/RuneButton.vue';
import { rollAway } from './scroll/scrollMotion.js';
import type { RuneIcon } from './scroll/runes.js';
import ScrollPanel from './scroll/ScrollPanel.vue';

const props = withDefaults(defineProps<{
    visible: boolean;
    summary: WorkspaceHoverSummary | null;
    feed?: ThreadFeed | null;
    actionLabel?: string | null;
    actionIcon?: RuneIcon;
    /** A hover peek: no close rune, and the pointer passes through it. */
    peek?: boolean;
}>(), {
    peek: false,
    feed: null,
    actionLabel: null,
    actionIcon: 'open',
});

const emit = defineEmits<{
    action: [];
    close: [];
}>();

const hobbyNote = computed(() => props.summary?.hobby?.trim() ?? '');

const title = computed(() => {
    if (props.feed) {
        return props.feed.threadName;
    }
    if (props.summary) {
        return props.summary.workspaceName;
    }
    return 'Summary';
});

function truncate(text: string | null, max: number): string {
    if (!text) {
        return '—';
    }
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= max) {
        return flat;
    }
    return `${flat.slice(0, Math.max(0, max - 3))}...`;
}
</script>

<style scoped>
.summary-scroll.is-peek {
    pointer-events: none;
}

.summary-scroll {
    position: absolute;
    z-index: 46;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    width: min(696px, calc(100% - 12px));
    height: min(402px, calc(100% - 12px));
}

.threads {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.threads li {
    display: grid;
    grid-template-columns: 78px minmax(72px, 32%) minmax(0, 1fr);
    gap: 9px;
    align-items: baseline;
}

.threads .pill {
    text-align: center;
    text-transform: uppercase;
    font-size: 1rem;
}

.pill.idle {
    color: #7a5a36;
}

.thread-name,
.message {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.feed {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.entry {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-width: 86%;
    padding: 6px 9px;
    border: 3px solid rgba(59, 36, 18, 0.35);
}

.entry.is-user {
    align-self: flex-end;
    text-align: right;
}

.role {
    font-size: 1rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #7a5a36;
}

.steps {
    list-style: none;
    margin: 0;
    padding: 0;
}

.step-name {
    margin-right: 9px;
    color: #2a4a6a;
}
</style>
