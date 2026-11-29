<template>
    <div class="connections">
        <div class="row between">
            <h3 class="grow">Connection server</h3>
            <span class="pill" :class="status?.running ? 'ok' : 'down'">
                {{ status?.running ? 'Running' : 'Stopped' }}
            </span>
        </div>
        <p class="hint">
            Lets devices and programs outside the app talk to the overlord: a phone,
            a desk gadget, a script. Each one has to be allowed before it can connect.
        </p>
        <label class="toggle">
            <input :checked="status?.enabled" type="checkbox" :disabled="busy" @change="setEnabled" />
            Run the connection server (and start it with the app)
        </label>
        <p v-if="status?.error" class="error">{{ status.error }}</p>

        <h4>How devices find it</h4>
        <form class="settings" @submit.prevent="saveSettings">
            <label>
                Network name
                <span class="suffixed">
                    <input v-model="draft.name" type="text" spellcheck="false" :disabled="!draft.announce || draft.reach === 'local'" />
                    <span>.local</span>
                </span>
            </label>
            <label>
                Port
                <input v-model.number="draft.port" type="number" min="1024" max="65534" :disabled="isFixed('port')" />
            </label>
            <label>
                Who can connect
                <select v-model="draft.reach">
                    <option value="network">Devices on this network</option>
                    <option value="local">Only programs on this computer</option>
                </select>
            </label>
            <label>
                New devices
                <select v-model="draft.newDevices">
                    <option value="ask">Ask me each time</option>
                    <option value="closed">Don't accept new ones</option>
                </select>
            </label>
            <label class="toggle wide">
                <input v-model="draft.announce" type="checkbox" :disabled="draft.reach === 'local' || isFixed('announce')" />
                Announce it on the network, so devices can find it by name
            </label>
            <div class="row wide">
                <button type="submit" class="is-primary" :disabled="!dirty || saving">
                    {{ saving ? 'Saving…' : status?.running ? 'Save and restart' : 'Save' }}
                </button>
                <span v-if="settingsError" class="error">{{ settingsError }}</span>
                <span v-else-if="status?.fixed.length" class="hint">
                    Set for this run, not saved: {{ status.fixed.join(', ') }}.
                </span>
            </div>
        </form>

        <template v-if="status?.running">
            <h4>Where to connect</h4>
            <dl class="addresses">
                <dt>Devices</dt>
                <dd><code>{{ status.addresses.connect[0] }}</code></dd>
                <dt>Scripts</dt>
                <dd><code>POST {{ status.addresses.http[0] }}</code></dd>
                <dt v-if="phoneAddress">Phones</dt>
                <dd v-if="phoneAddress"><code>{{ phoneAddress }}</code></dd>
            </dl>
            <p class="hint">
                <template v-if="otherHosts">Also reachable at {{ otherHosts }}. </template>
                How to talk to it: <code>docs/connections.md</code>.
            </p>
            <div v-if="phoneQr && status.settings.reach === 'network'" class="phone">
                <img :src="phoneQr" alt="QR code for the phone page" />
                <p class="hint">
                    Talk to him from a phone: scan this with its camera (on the same Wi-Fi).
                    The phone warns once that the page's certificate isn't from an authority it
                    knows: it's this app's own, so carry on to the page. Then allow the phone here
                    when it asks.
                </p>
            </div>
        </template>

        <section v-if="status?.pending.length" class="pending">
            <h4>Asking to connect</h4>
            <ul class="ink-list">
                <li v-for="request in status.pending" :key="request.id" class="request">
                    <div class="grow">
                        <strong>{{ request.name }}</strong>
                        <span class="hint">{{ request.kind }} at {{ request.address }}</span>
                        <span class="hint">If it shows a code, it should be <strong>{{ request.code }}</strong>.</span>
                    </div>
                    <button type="button" class="is-primary" @click="approve(request.id)">Allow</button>
                    <button type="button" @click="deny(request.id)">Deny</button>
                </li>
            </ul>
        </section>

        <h4>Devices</h4>
        <ul v-if="status?.devices.length" class="ink-list">
            <li v-for="device in status.devices" :key="device.id" class="device">
                <div class="grow">
                    <strong>{{ device.name }}</strong>
                    <span class="hint">{{ device.kind }} · {{ seen(device) }}</span>
                </div>
                <span v-if="device.online" class="pill ok">online</span>
                <RuneButton
                    icon="trash"
                    size="small"
                    :label="`Remove ${device.name}`"
                    @click="remove(device.id)"
                />
            </li>
        </ul>
        <p v-else class="hint">None yet. A device appears here once you allow it.</p>

        <h4>Keys for scripts</h4>
        <p class="hint">
            For things that can't pair themselves (Shortcuts, Stream Deck, a cron job):
            send <code>Authorization: Bearer &lt;key&gt;</code> with each request.
        </p>
        <div class="row">
            <input v-model="keyName" type="text" placeholder="What it's for (e.g. Stream Deck)" @keydown.enter.prevent="createKey" />
            <RuneButton icon="plus" size="small" tone="gold" label="Create key" @click="createKey" />
        </div>
        <div v-if="newKey" class="new-key">
            <span class="hint">The key for <strong>{{ newKey.name }}</strong>. It's only shown this once:</span>
            <div class="row">
                <code class="grow">{{ newKey.key }}</code>
                <RuneButton icon="copy" size="small" label="Copy key" @click="copy(newKey.key)" />
            </div>
            <span v-if="copied" class="hint">Copied.</span>
        </div>

        <h4>Speech</h4>
        <p class="hint">
            An OpenAI key lets devices with a microphone talk to the overlord, and
            ones with a speaker hear him. Without one, devices can still send and
            receive text.
        </p>
        <p class="hint">{{ status?.voice ? 'A key is set.' : 'No key yet: speech is off.' }}</p>
        <div class="row">
            <input v-model="voiceKey" type="password" autocomplete="off" placeholder="sk-…" />
            <button type="button" class="is-primary" :disabled="!voiceKey.trim()" @click="saveVoiceKey(voiceKey)">Save</button>
            <button v-if="status?.voice" type="button" @click="saveVoiceKey(null)">Clear</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { ConnectionDevice, ConnectionsSettings, ConnectionsStatus } from '../../electron/Api';
import QRCode from 'qrcode';
import RuneButton from './scroll/RuneButton.vue';

/** Settings → Connections: the overlord's bridge to devices outside the app. */
const status = ref<ConnectionsStatus | null>(null);
const busy = ref(false);
const keyName = ref('');
const newKey = ref<{ name: string; key: string } | null>(null);
const copied = ref(false);
const voiceKey = ref('');
let unsubscribe: (() => void) | null = null;

/** The settings being edited (saved together: a running server restarts). */
const draft = reactive<ConnectionsSettings>({
    name: '',
    port: 7801,
    reach: 'network',
    announce: true,
    newDevices: 'ask',
});
const saving = ref(false);
const settingsError = ref('');

const dirty = computed(() => {
    const saved = status.value?.settings;
    return Boolean(saved) && (Object.keys(draft) as Array<keyof ConnectionsSettings>)
        .some((key) => draft[key] !== saved![key]);
});

const otherHosts = computed(() => (status.value?.addresses.connect.slice(1) ?? [])
    .map((address) => address.replace(/^ws:\/\//, '').replace(/\/connect$/, ''))
    .join(', '));

/** The phone page, by IP address where there is one: phones don't all find .local names. */
const phoneAddress = computed(() => {
    const phones = status.value?.addresses.phone ?? [];
    return phones.find((address) => /\/\/\d+\.\d+\.\d+\.\d+:/.test(address)) ?? phones[0] ?? null;
});
const phoneQr = ref<string | null>(null);
watch(phoneAddress, async (address) => {
    phoneQr.value = address
        ? await QRCode.toDataURL(address, { margin: 1, width: 132, color: { dark: '#2b1a0c', light: '#f6ead0' } })
        : null;
}, { immediate: true });

function isFixed(key: keyof ConnectionsSettings): boolean {
    return status.value?.fixed.includes(key) ?? false;
}

async function saveSettings() {
    saving.value = true;
    settingsError.value = '';
    try {
        status.value = await window.agentController.connectionsConfigure({ ...draft });
        Object.assign(draft, status.value.settings);
    } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        settingsError.value = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    } finally {
        saving.value = false;
    }
}

onMounted(async () => {
    unsubscribe = window.agentController.onConnectionsEvent(() => {
        void refresh();
    });
    await refresh();
});

onBeforeUnmount(() => unsubscribe?.());

async function refresh() {
    const wasDirty = dirty.value;
    status.value = await window.agentController.connectionsStatus();
    // Keep edits in progress; otherwise show what's saved.
    if (!wasDirty) {
        Object.assign(draft, status.value.settings);
    }
}

async function setEnabled(event: Event) {
    busy.value = true;
    try {
        status.value = await window.agentController.connectionsSetEnabled((event.target as HTMLInputElement).checked);
    } finally {
        busy.value = false;
    }
}

async function approve(requestId: string) {
    await window.agentController.connectionsApprove(requestId);
    await refresh();
}

async function deny(requestId: string) {
    await window.agentController.connectionsDeny(requestId);
    await refresh();
}

async function remove(deviceId: string) {
    await window.agentController.connectionsRemoveDevice(deviceId);
    await refresh();
}

async function createKey() {
    const name = keyName.value.trim() || 'Script';
    const created = await window.agentController.connectionsCreateKey(name);
    newKey.value = { name: created.device.name, key: created.key };
    keyName.value = '';
    await refresh();
}

async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    window.setTimeout(() => {
        copied.value = false;
    }, 1500);
}

async function saveVoiceKey(key: string | null) {
    status.value = await window.agentController.connectionsSetVoiceKey(key);
    voiceKey.value = '';
}

function seen(device: ConnectionDevice): string {
    if (device.online) {
        return 'connected now';
    }
    if (!device.lastSeenAt) {
        return 'never connected';
    }
    const minutes = Math.round((Date.now() - device.lastSeenAt) / 60_000);
    if (minutes < 1) {
        return 'seen just now';
    }
    if (minutes < 60) {
        return `seen ${minutes} min ago`;
    }
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `seen ${hours} h ago` : `seen ${new Date(device.lastSeenAt).toLocaleDateString()}`;
}
</script>

<style scoped>
.connections {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.row {
    display: flex;
    align-items: center;
    gap: 9px;
}

.between {
    justify-content: space-between;
}

.grow {
    flex: 1;
    min-width: 0;
}

.toggle {
    display: flex;
    align-items: center;
    gap: 9px;
}

.settings {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px 12px;
}

.settings > label:not(.toggle) {
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.settings .wide {
    grid-column: 1 / -1;
}

.suffixed {
    display: flex;
    align-items: center;
    gap: 6px;
}

.suffixed input {
    flex: 1;
    min-width: 0;
}

.addresses {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 3px 12px;
    margin: 0;
}

.addresses dt {
    color: #7a5a36;
}

.addresses dd {
    margin: 0;
    overflow-wrap: anywhere;
}

.phone {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 8px;
}

.phone img {
    width: 132px;
    height: 132px;
    image-rendering: pixelated;
    border: 3px solid var(--ink-faint);
}

.phone .hint {
    margin: 0;
}

.request,
.device {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 9px;
    border: 3px solid var(--ink-faint);
    background: rgba(255, 248, 225, 0.35);
}

.request > div,
.device > div {
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.request strong,
.device strong {
    font-weight: 400;
}

.pending .request {
    border-style: dashed;
    border-color: #7d2a17;
}

.new-key {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 9px;
    border: 3px dashed var(--ink-faint);
}

.new-key code {
    overflow-wrap: anywhere;
}

.error {
    color: #7d2a17;
}
</style>
