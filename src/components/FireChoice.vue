<template>
    <!-- A goblin let go over the fire (GoblinGrab): save it, or burn it
         (its thread's dead)? Either side of it as it hangs there. -->
    <div
        v-if="offering"
        class="fire-choice parchment"
        :style="{ left: `${offering.x}px`, top: `${offering.y}px` }"
    >
        <button type="button" :disabled="offering.busy" @click="emit('answer', false)">
            Save it
        </button>
        <button
            type="button"
            class="is-primary"
            :disabled="offering.busy || Boolean(offering.error)"
            @click="emit('answer', true)"
        >
            Burn it
        </button>
        <p v-if="offering.error" class="fire-choice-error">{{ offering.error }}</p>
    </div>
</template>

<script setup lang="ts">
import type { FireOffer } from '../composables/useFireOffer.js';

defineProps<{ offering: FireOffer | null }>();
const emit = defineEmits<{ answer: [burn: boolean] }>();
</script>

<style scoped>
.fire-choice {
    position: fixed;
    z-index: 6000;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    /* Room for the goblin hanging between them. */
    column-gap: 120px;
    row-gap: 8px;
    width: max-content;
    max-width: 360px;
    transform: translate(-50%, -50%);
}

.fire-choice button {
    min-width: 96px;
}

.fire-choice-error {
    flex-basis: 100%;
    margin: 0;
    padding: 2px 8px;
    background: #f1e2b6;
    border: 3px solid var(--wax);
    color: var(--wax);
    text-align: center;
}
</style>
