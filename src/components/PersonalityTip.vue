<template>
    <div
        v-if="visible && personality"
        class="personality-tip"
        :style="{ left: `${x + 12}px`, top: `${y + 12}px` }"
    >
        <strong>{{ personality.name }}</strong>
        <p>{{ personality.blurb }}</p>
        <ul>
            <li v-for="trait in personality.traits" :key="trait">{{ trait }}</li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import type { FacePersonality } from '../characters/types.js';

defineProps<{
    visible: boolean;
    personality: FacePersonality | null;
    x: number;
    y: number;
}>();
</script>

<style scoped>
.personality-tip {
    position: fixed;
    z-index: 40;
    max-width: 260px;
    padding: 12px 14px;
    border: 1px solid var(--line);
    background: var(--panel);
    box-shadow: var(--shadow);
    pointer-events: none;
}

.personality-tip strong {
    display: block;
    margin-bottom: 6px;
    font-size: 1rem;
}

.personality-tip p,
.personality-tip li {
    margin: 0;
    color: var(--mute);
    font-size: 0.9rem;
    line-height: 1.4;
}

.personality-tip ul {
    margin: 8px 0 0;
    padding-left: 1.1rem;
}
</style>
