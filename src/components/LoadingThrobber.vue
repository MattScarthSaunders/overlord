<template>
    <Transition name="dim" appear>
        <div v-if="active" class="loading-dim" role="status" aria-live="polite">
            <div class="throbber" aria-hidden="true" />
            <span class="label">{{ label }}</span>
        </div>
    </Transition>
</template>

<script setup lang="ts">
/**
 * Loading: the window darkens in from its edges (a vignette closing in), with
 * a small spinner in the middle, and opens back out when loading is done.
 */
withDefaults(defineProps<{
    active?: boolean;
    /** Read out to screen readers; not shown. */
    label?: string;
}>(), {
    active: true,
    label: 'Loading...',
});
</script>

<style scoped>
/* Animatable, so the dark can creep in from the edges. */
@property --dim-clear {
    syntax: '<percentage>';
    inherits: false;
    initial-value: 30%;
}

.loading-dim {
    --dim-clear: 30%;
    position: fixed;
    inset: 0;
    z-index: 20;
    display: grid;
    place-items: center;
    pointer-events: none;
    background: radial-gradient(
        ellipse 75% 75% at 50% 50%,
        rgba(3, 5, 4, 0) var(--dim-clear),
        rgba(3, 5, 4, 0.72) calc(var(--dim-clear) + 70%)
    );
}

.dim-enter-active {
    transition: --dim-clear 0.6s cubic-bezier(0.2, 0.6, 0.3, 1), opacity 0.35s ease;
}

.dim-leave-active {
    transition: --dim-clear 0.5s cubic-bezier(0.5, 0, 0.8, 0.4), opacity 0.5s ease;
}

.dim-enter-from,
.dim-leave-to {
    --dim-clear: 110%;
    opacity: 0;
}

.throbber {
    width: 28px;
    height: 28px;
    border: 3px solid rgba(232, 239, 228, 0.2);
    border-top-color: rgba(232, 239, 228, 0.85);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
}

.label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
</style>
