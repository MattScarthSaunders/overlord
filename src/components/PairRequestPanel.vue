<template>
    <ScrollPanel
        class="pair-request"
        title="Who goes there?"
        subtitle="A device wants to talk to the overlord"
        @close="decide(false)"
    >
        <p class="who">
            <strong>{{ request.name }}</strong>
            <span class="hint">{{ request.kind }} at {{ request.address }}</span>
        </p>
        <p class="hint">If it shows a code, check it matches:</p>
        <p class="code">{{ request.code }}</p>
        <p class="hint">
            Once allowed, it can ask the overlord to do anything he can do in this
            app. You can remove it later in Settings → Connections.
        </p>
        <div class="row">
            <button type="button" class="is-primary" @click="decide(true)">Allow</button>
            <button type="button" @click="decide(false)">Deny</button>
        </div>
    </ScrollPanel>
</template>

<script setup lang="ts">
import type { PairRequest } from '../../electron/Api.js';
import ScrollPanel from './scroll/ScrollPanel.vue';

/** A device asking to pair with the connection server: allow or deny it. */
const props = defineProps<{ request: PairRequest }>();
const emit = defineEmits<{ close: [] }>();

async function decide(allow: boolean) {
    if (allow) {
        await window.agentController.connectionsApprove(props.request.id);
    } else {
        await window.agentController.connectionsDeny(props.request.id);
    }
    emit('close');
}
</script>

<style scoped>
/* Above everything, the overlord's scroll included: it needs an answer. */
.pair-request.scroll-root {
    z-index: 70;
}

.who {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 0;
    font-size: 1.6rem;
}

.who strong {
    font-weight: 400;
}

.code {
    margin: 0;
    font-size: 3rem;
    letter-spacing: 0.3em;
    color: #5a2d91;
}

.row {
    display: flex;
    gap: 9px;
}
</style>
