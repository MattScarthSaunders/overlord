<template>
    <div
        v-if="visible"
        class="hover-tip"
        :style="{ left: `${x + 12}px`, top: `${y + 12}px` }"
    >
        <p v-if="thought" class="thought">{{ thought }}</p>
        <p v-else-if="thoughtLoading" class="thought loading">Loading last reply...</p>
        <template v-if="personality">
            <strong>{{ personality.name }}</strong>
            <p>{{ personality.blurb }}</p>
            <ul>
                <li v-for="trait in personality.traits" :key="trait">{{ trait }}</li>
            </ul>
        </template>
    </div>
</template>

<script setup lang="ts">
import type { FacePersonality } from '../characters/types.js';

defineProps<{
    visible: boolean;
    personality: FacePersonality | null;
    thought: string | null;
    thoughtLoading: boolean;
    x: number;
    y: number;
}>();
</script>

<style scoped>
.hover-tip {
    position: fixed;
    z-index: 40;
    max-width: 280px;
    padding: 12px 14px;
    border: 1px solid var(--line);
    background: var(--panel);
    box-shadow: var(--shadow);
    pointer-events: none;
}

.hover-tip strong {
    display: block;
    margin-bottom: 6px;
    font-size: 1rem;
}

.hover-tip p,
.hover-tip li {
    margin: 0;
    color: var(--mute);
    font-size: 0.9rem;
    line-height: 1.4;
}

.hover-tip .thought {
    margin-bottom: 10px;
    color: var(--ink);
    white-space: pre-wrap;
}

.hover-tip .thought.loading {
    color: var(--mute);
    font-style: italic;
}

.hover-tip ul {
    margin: 8px 0 0;
    padding-left: 1.1rem;
}
</style>
