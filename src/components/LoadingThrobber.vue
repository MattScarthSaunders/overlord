<template>
    <div class="throbber-wrap" role="status" aria-live="polite">
        <div class="throbber" aria-hidden="true" />
        <p>{{ label }}</p>
    </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    label?: string;
}>(), {
    label: 'Loading...',
});
</script>

<style scoped>
.throbber-wrap {
    position: absolute;
    inset: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    background: rgba(247, 244, 239, 0.72);
    color: var(--ink-on-light);
}

.throbber {
    width: 28px;
    height: 28px;
    border: 3px solid var(--line);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
}

.throbber-wrap p {
    margin: 0;
    font-size: 0.92rem;
}

@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
</style>
