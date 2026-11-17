<template>
    <div
        v-if="visible"
        class="summary-tip"
        :class="{ 'is-beside-list': besideList }"
    >
        <div class="tip-head">
            <strong>{{ title }}</strong>
            <button
                v-if="actionLabel"
                type="button"
                class="tip-action"
                @click="emit('action')"
            >
                {{ actionLabel }}
            </button>
        </div>
        <template v-if="feed">
            <div
                v-if="feed.entries.length"
                class="feed"
            >
                <article
                    v-for="entry in feed.entries"
                    :key="entry.id"
                    class="entry"
                    :class="`is-${entry.role}`"
                >
                    <span class="role">{{ entry.role === 'user' ? 'You' : 'Agent' }}</span>
                    <p
                        v-if="entry.text"
                        class="text"
                    >{{ truncate(entry.text, 180) }}</p>
                    <ul
                        v-if="entry.steps.length"
                        class="steps"
                    >
                        <li
                            v-for="(step, index) in entry.steps"
                            :key="`${entry.id}-${index}`"
                        >
                            <span class="step-name">{{ step.name }}</span>
                            <span
                                v-if="step.detail"
                                class="step-detail"
                            >{{ step.detail }}</span>
                        </li>
                    </ul>
                </article>
            </div>
            <p
                v-else
                class="empty"
            >
                No transcript yet
            </p>
        </template>
        <template v-else-if="summary">
            <p
                v-if="summary.hobby"
                class="hobby"
            >
                {{ hobbyNote }}
            </p>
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
                    <span class="message">{{ truncate(thread.lastMessage, 96) }}</span>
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
import type { ThreadFeed, WorkspaceHoverSummary } from '../../electron/Api.js';

const props = defineProps<{
    visible: boolean;
    summary: WorkspaceHoverSummary | null;
    feed?: ThreadFeed | null;
    actionLabel?: string | null;
    besideList?: boolean;
}>();

const emit = defineEmits<{
    action: [];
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
.summary-tip {
    position: absolute;
    z-index: 46;
    left: 50%;
    top: 12px;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    width: min(560px, 100%);
    height: 320px;
    padding: 12px 14px;
    border: 1px solid var(--line);
    background: var(--panel);
    box-shadow: var(--shadow);
    pointer-events: auto;
}

.summary-tip.is-beside-list {
    left: 12px;
    transform: none;
    width: min(520px, calc(100% - 340px));
}

.tip-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex: 0 0 auto;
}

.tip-head strong {
    display: block;
    min-width: 0;
    font-size: 1rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tip-action {
    flex: 0 0 auto;
    border: 1px solid var(--line);
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    padding: 6px 12px;
    font: inherit;
    cursor: pointer;
}

.tip-action:hover {
    filter: brightness(1.08);
}

.hobby {
    margin: 4px 0 0;
    color: var(--mute);
    font-size: 0.82rem;
    font-style: italic;
    line-height: 1.35;
}

.threads {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: hidden;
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

.feed {
    margin: 10px 0 0;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 10px;
    overflow: hidden;
}

.entry {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 82%;
    padding: 8px 10px;
    border: 1px solid rgba(190, 210, 180, 0.16);
    background: rgba(8, 16, 12, 0.55);
}

.entry.is-assistant {
    align-self: flex-start;
}

.entry.is-user {
    align-self: flex-end;
    align-items: flex-end;
    text-align: right;
    border-color: rgba(61, 180, 255, 0.28);
    background: rgba(20, 40, 52, 0.72);
}

.role {
    font-size: 0.68rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--mute);
}

.entry.is-assistant .role {
    color: #7dce6a;
}

.entry.is-user .role {
    color: #8ecfff;
}

.entry.is-user .steps {
    align-items: flex-end;
}

.entry.is-user .steps li {
    justify-content: flex-end;
}

.text {
    margin: 0;
    font-size: 0.84rem;
    line-height: 1.4;
    color: var(--ink);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    overflow: hidden;
}

.steps {
    margin: 2px 0 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.steps li {
    display: flex;
    gap: 8px;
    align-items: baseline;
    font-size: 0.78rem;
    line-height: 1.3;
    min-width: 0;
}

.step-name {
    flex: 0 0 auto;
    color: #9ec8ff;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.72rem;
}

.step-detail {
    color: var(--mute);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
}

.empty {
    margin: 8px 0 0;
    color: var(--mute);
    font-size: 0.84rem;
    font-style: italic;
}
</style>
