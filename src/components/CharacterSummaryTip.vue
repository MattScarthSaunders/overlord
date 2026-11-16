<template>
    <div
        v-if="visible"
        class="summary-tip"
    >
        <template v-if="summary">
            <strong>{{ summary.name }}</strong>
            <p
                v-if="summary.hobby"
                class="hobby"
            >
                {{ hobbyNote }}
            </p>
            <p class="workspace">{{ summary.workspaceName }}</p>
            <ul
                v-if="summary.threads.length"
                class="threads"
            >
                <li
                    v-for="thread in summary.threads"
                    :key="thread.id"
                >
                    <span
                        class="activity"
                        :class="`is-${thread.activity}`"
                    >{{ thread.activity }}</span>
                    <span class="thread-name">{{ thread.name }}</span>
                    <span class="message">{{ truncate(thread.lastMessage) }}</span>
                </li>
            </ul>
            <p
                v-else
                class="empty"
            >
                No active or idle threads
            </p>
        </template>
        <p
            v-else
            class="empty"
        >
            Loading summary...
        </p>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { WorkspaceHoverSummary } from '../../electron/Api.js';

const props = defineProps<{
    visible: boolean;
    summary: WorkspaceHoverSummary | null;
}>();

const hobbyNote = computed(() => props.summary?.hobby?.trim() ?? '');

function truncate(text: string | null): string {
    if (!text) {
        return '—';
    }
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= 96) {
        return flat;
    }
    return `${flat.slice(0, 93)}...`;
}
</script>

<style scoped>
.summary-tip {
    position: absolute;
    z-index: 40;
    left: 50%;
    top: 12px;
    transform: translateX(-50%);
    max-width: min(520px, 100%);
    width: max-content;
    min-width: min(280px, 100%);
    padding: 12px 14px;
    border: 1px solid var(--line);
    background: var(--panel);
    box-shadow: var(--shadow);
    pointer-events: none;
}

.summary-tip strong {
    display: block;
    font-size: 1rem;
}

.hobby {
    margin: 4px 0 0;
    color: var(--mute);
    font-size: 0.82rem;
    font-style: italic;
    line-height: 1.35;
}

.workspace {
    margin: 8px 0 0;
    color: var(--ink);
    font-size: 0.88rem;
    line-height: 1.35;
}

.threads {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.threads li {
    display: grid;
    grid-template-columns: auto minmax(72px, 34%) minmax(0, 1fr);
    gap: 8px;
    align-items: baseline;
    font-size: 0.82rem;
    line-height: 1.35;
}

.activity {
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-size: 0.68rem;
    color: var(--mute);
}

.activity.is-active {
    color: #7dce6a;
}

.activity.is-idle {
    color: #c5d2c6;
}

.thread-name {
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.message {
    color: var(--mute);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.empty {
    margin: 8px 0 0;
    color: var(--mute);
    font-size: 0.84rem;
    font-style: italic;
}
</style>
