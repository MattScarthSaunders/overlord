<template>
    <div class="settings-backdrop" @click.self="emit('close')">
        <aside class="settings-panel" :class="{ wide: tab === 'hand' }">
            <header>
                <h2>Settings</h2>
                <button type="button" class="icon-btn" @click="emit('close')">Close</button>
            </header>
            <nav class="tabs">
                <button
                    type="button"
                    :class="{ active: tab === 'app' }"
                    @click="openAppTab"
                >
                    App
                </button>
                <button
                    type="button"
                    :class="{ active: tab === 'hand' }"
                    @click="openHandTab"
                >
                    Local server
                </button>
            </nav>
            <section v-if="tab === 'app'">
                <label>
                    Cursor user directory
                    <input v-model="cursorUserDir" type="text" placeholder="Leave blank for default" />
                </label>
                <label>
                    Cursor API key
                    <input
                        v-model="cursorApiKey"
                        type="password"
                        placeholder="Needed to continue chats"
                        autocomplete="off"
                    />
                </label>
                <label class="toggle">
                    <input v-model="claudeEnabled" type="checkbox" />
                    Show Claude Code workspaces
                </label>
                <label>
                    Claude config directory
                    <input
                        v-model="claudeConfigDir"
                        type="text"
                        placeholder="Leave blank for ~/.claude"
                        :disabled="!claudeEnabled"
                    />
                </label>
                <label>
                    Preferred browser
                    <select v-model="preferredBrowser">
                        <option
                            v-for="browser in browsers"
                            :key="browser.id"
                            :value="browser.id === 'default' ? '' : browser.id"
                        >
                            {{ browser.label }}
                        </option>
                    </select>
                </label>
                <p class="hint">
                    Default Cursor user dir is ~/Library/Application Support/Cursor/User.
                    Claude sessions are read from ~/.claude/projects (or CLAUDE_CONFIG_DIR).
                </p>
                <div class="actions">
                    <button type="button" class="primary" @click="save">Save</button>
                </div>
                <section class="mcp-section">
                    <h3>MCP access tokens</h3>
                    <p class="hint">
                        One token per user/connection. Once any token exists, callers must send
                        <code>Authorization: Bearer &lt;token&gt;</code> to
                        <code>http://127.0.0.1:7810/mcp</code>.
                    </p>
                    <div class="token-create">
                        <input
                            v-model="tokenLabel"
                            type="text"
                            placeholder="Label (e.g. matthew)"
                            @keydown.enter.prevent="createToken"
                        />
                        <button type="button" class="primary" @click="createToken">
                            Create token
                        </button>
                    </div>
                    <ul v-if="mcpTokens.length" class="token-list">
                        <li v-for="entry in mcpTokens" :key="entry.id">
                            <div class="token-meta">
                                <strong>{{ entry.label }}</strong>
                                <code>{{ entry.token }}</code>
                            </div>
                            <div class="token-actions">
                                <button type="button" class="icon-btn" @click="copyToken(entry.token)">
                                    Copy
                                </button>
                                <button type="button" class="icon-btn" @click="revokeToken(entry.id)">
                                    Revoke
                                </button>
                            </div>
                        </li>
                    </ul>
                    <p v-else class="hint">No tokens yet — MCP stays open on localhost.</p>
                    <p v-if="copyNotice" class="copy-notice">{{ copyNotice }}</p>
                </section>
            </section>
            <section v-else class="hand-tab">
                <div class="hand-top">
                    <div>
                        <p class="eyebrow">Hexi</p>
                        <h3>Local server</h3>
                    </div>
                    <div class="pill" :class="handStatus?.running ? 'ok' : 'down'">
                        {{ handStatus?.running ? 'Running' : 'Stopped' }}
                    </div>
                </div>
                <label class="toggle">
                    <input
                        v-model="openAtLogin"
                        type="checkbox"
                        @change="saveOpenAtLogin"
                    />
                    Open Agent Controller at login
                </label>
                <label class="toggle">
                    <input
                        v-model="handStartOnLaunch"
                        type="checkbox"
                        @change="saveHandLaunch"
                    />
                    Start local server when app launches
                </label>
                <div class="row wrap">
                    <button type="button" class="ghost" @click="openLoginItems">
                        Open Login Items in System Settings
                    </button>
                </div>
                <p class="hint">
                    {{
                        handStatus?.running
                            ? `Listening for pucks at ${handStatus.deviceGateway}`
                            : 'Server is stopped. Start it to accept puck connections.'
                    }}
                </p>
                <div v-if="handStatus?.needsOpenAi" class="card">
                    <h4>Add your OpenAI key</h4>
                    <p class="hint">Needed for speech and chat on the puck. Stored in ~/.hand/.env.</p>
                    <input v-model="firstOpenAi" type="password" autocomplete="off" placeholder="sk-…" />
                    <div class="row">
                        <button type="button" class="primary" :disabled="handBusy" @click="saveFirstKey">
                            Save and continue
                        </button>
                    </div>
                    <p class="msg" :class="firstMsgKind">{{ firstMsg }}</p>
                </div>
                <div class="card">
                    <div class="row between">
                        <h4>Server</h4>
                        <div class="row">
                            <button type="button" :disabled="handBusy" @click="startHand">Start</button>
                            <button type="button" :disabled="handBusy" @click="stopHand">Stop</button>
                            <button type="button" class="primary" :disabled="handBusy" @click="restartHand">
                                Restart
                            </button>
                        </div>
                    </div>
                    <dl v-if="handStatus" class="facts">
                        <dt>Gateway</dt>
                        <dd>{{ handStatus.gateway }}</dd>
                        <dt>Puck URL</dt>
                        <dd>{{ handStatus.deviceGateway }}</dd>
                        <dt>LAN</dt>
                        <dd>{{ handStatus.lanIps.length ? handStatus.lanIps.join(', ') : '—' }}</dd>
                        <dt>Home</dt>
                        <dd>{{ handStatus.home }}</dd>
                    </dl>
                    <div class="row wrap">
                        <button type="button" class="ghost" @click="openHandPath('log')">Open logs</button>
                        <button type="button" class="ghost" @click="openHandPath('env')">Open .env</button>
                        <button type="button" class="ghost" @click="openHandPath('home')">Open ~/.hand</button>
                    </div>
                    <p class="msg" :class="serverMsgKind">{{ serverMsg }}</p>
                </div>
                <div class="card">
                    <h4>Your Hexi account</h4>
                    <p class="hint">Who you are, which puck is yours, and your A3 / Hotel tokens.</p>
                    <div class="row between">
                        <label class="grow">
                            Person
                            <select
                                :value="handStatus?.selectedPersonId ?? ''"
                                :disabled="handBusy"
                                @change="onPersonChange"
                            >
                                <option
                                    v-if="!(handStatus?.people?.length)"
                                    value=""
                                >
                                    No people yet
                                </option>
                                <option
                                    v-for="person in handStatus?.people ?? []"
                                    :key="person.id"
                                    :value="person.id"
                                >
                                    {{ person.name }} · {{ person.email }}
                                </option>
                            </select>
                        </label>
                        <button type="button" :disabled="handBusy" @click="showOnboard = true">
                            New person
                        </button>
                    </div>
                    <div v-if="showOnboard" class="onboard">
                        <label>
                            Name
                            <input v-model="newName" autocomplete="name" />
                        </label>
                        <label>
                            Email
                            <input v-model="newEmail" type="email" autocomplete="email" />
                        </label>
                        <div class="row">
                            <button type="button" class="primary" :disabled="handBusy" @click="createPerson">
                                Create
                            </button>
                            <button type="button" @click="showOnboard = false">Cancel</button>
                        </div>
                    </div>
                    <p class="hint">{{ vaultStatusText }}</p>
                    <label>
                        A3 access token
                        <textarea v-model="vaultA3" rows="2" placeholder="Paste to set / replace" />
                    </label>
                    <label>
                        Hotel Universe API key
                        <textarea v-model="vaultHotel" rows="2" placeholder="Paste to set / replace" />
                    </label>
                    <div class="row wrap">
                        <button type="button" class="primary" :disabled="handBusy" @click="saveVault">
                            Save tokens
                        </button>
                        <button type="button" :disabled="handBusy" @click="clearVault('a3')">Clear A3</button>
                        <button type="button" :disabled="handBusy" @click="clearVault('hotel')">
                            Clear Hotel
                        </button>
                    </div>
                    <p class="msg" :class="vaultMsgKind">{{ vaultMsg }}</p>
                    <h4 class="subhead">Devices</h4>
                    <div v-if="!(handStatus?.devices?.length)" class="hint">
                        {{
                            handStatus?.running
                                ? 'No devices registered yet. Point a puck at the local gateway.'
                                : 'Start the server to see devices.'
                        }}
                    </div>
                    <div
                        v-for="device in handStatus?.devices ?? []"
                        :key="device.id"
                        class="device"
                    >
                        <div>
                            <strong>{{ device.id }}</strong>
                            <div class="hint">
                                {{ deviceLabel(device) }}{{ device.online ? ' · online' : '' }}
                            </div>
                        </div>
                        <button
                            v-if="!device.person_id && handStatus?.selectedPersonId"
                            type="button"
                            :disabled="handBusy"
                            @click="bindDevice(device.id)"
                        >
                            Bind to selected person
                        </button>
                        <span
                            v-else-if="device.person_id === handStatus?.selectedPersonId"
                            class="pill ok"
                        >
                            Yours
                        </span>
                        <span v-else class="pill down">
                            {{ device.online ? 'Online' : 'Offline' }}
                        </span>
                    </div>
                    <p class="msg" :class="deviceMsgKind">{{ deviceMsg }}</p>
                </div>
                <div class="card">
                    <h4>Server configuration</h4>
                    <p class="hint">
                        Machine settings in <code>~/.hand/.env</code>. Leave secret fields blank to keep the current value. Restart after saving.
                    </p>
                    <label v-for="field in handStatus?.fields ?? []" :key="field.key">
                        {{ field.label }}{{ field.required ? ' *' : '' }}{{ field.secret && field.configured ? ' · saved' : '' }}
                        <input
                            v-model="envDraft[field.key]"
                            :type="field.secret ? 'password' : 'text'"
                            :placeholder="envPlaceholder(field)"
                            autocomplete="off"
                            spellcheck="false"
                        />
                    </label>
                    <div class="row">
                        <button type="button" class="primary" :disabled="handBusy" @click="saveEnv(false)">
                            Save
                        </button>
                        <button type="button" :disabled="handBusy" @click="saveEnv(true)">
                            Save and restart
                        </button>
                    </div>
                    <p class="msg" :class="configMsgKind">{{ configMsg }}</p>
                </div>
            </section>
        </aside>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import type {
    BrowserOption,
    HandEnvField,
    HandServerStatus,
    McpAccessToken,
} from '../../electron/Api';

const emit = defineEmits<{
    close: [];
    saved: [];
}>();

const tab = ref<'app' | 'hand'>('app');
const cursorUserDir = ref('');
const cursorApiKey = ref('');
const claudeEnabled = ref(true);
const claudeConfigDir = ref('');
const preferredBrowser = ref('');
const handStartOnLaunch = ref(false);
const openAtLogin = ref(false);
const browsers = ref<BrowserOption[]>([]);
const tokenLabel = ref('');
const mcpTokens = ref<McpAccessToken[]>([]);
const copyNotice = ref('');
const handStatus = ref<HandServerStatus | null>(null);
const handBusy = ref(false);
const firstOpenAi = ref('');
const firstMsg = ref('');
const firstMsgKind = ref('');
const serverMsg = ref('');
const serverMsgKind = ref('');
const vaultMsg = ref('');
const vaultMsgKind = ref('');
const deviceMsg = ref('');
const deviceMsgKind = ref('');
const configMsg = ref('');
const configMsgKind = ref('');
const showOnboard = ref(false);
const newName = ref('');
const newEmail = ref('');
const vaultA3 = ref('');
const vaultHotel = ref('');
const envDraft = reactive<Record<string, string>>({});
let pollTimer: number | null = null;

const vaultStatusText = computed(() => {
    const status = handStatus.value;
    if (!status?.selectedPersonId || !status.vault) {
        return status?.people?.length
            ? 'Select a person.'
            : 'Create a person to store A3 / Hotel tokens.';
    }
    const vault = status.vault as {
        vault?: {
            a3?: { configured?: boolean; hint?: string };
            hotel?: { configured?: boolean; hint?: string };
        };
        connected?: { google?: boolean; slack_user?: boolean };
    };
    const a3 = vault.vault?.a3;
    const hotel = vault.vault?.hotel;
    const connected = vault.connected ?? {};
    const puckPerson = status.devices.find((d) => d.online && d.person_id)?.person_id;
    const puckNote = puckPerson && puckPerson !== status.selectedPersonId
        ? 'Warning: the online puck is bound to a different person — tokens here won\'t apply to it.'
        : puckPerson
            ? 'Editing the person bound to the online puck.'
            : '';
    return [
        a3?.configured ? `A3 saved (${a3.hint})` : 'A3 not set',
        hotel?.configured ? `Hotel saved (${hotel.hint})` : 'Hotel not set',
        connected.google ? 'Calendar connected' : 'Calendar not connected',
        connected.slack_user ? 'Slack user connected' : 'Slack user not connected',
        puckNote,
    ].filter(Boolean).join(' · ');
});

onMounted(async () => {
    const settings = await window.agentController.getSettings();
    cursorUserDir.value = settings.cursorUserDir ?? '';
    cursorApiKey.value = settings.cursorApiKey ?? '';
    claudeEnabled.value = settings.claudeEnabled !== false;
    claudeConfigDir.value = settings.claudeConfigDir ?? '';
    preferredBrowser.value = settings.preferredBrowser ?? '';
    handStartOnLaunch.value = settings.handStartOnLaunch === true;
    openAtLogin.value = await window.agentController.getOpenAtLogin();
    browsers.value = await window.agentController.listBrowsers();
    mcpTokens.value = await window.agentController.listMcpTokens();
});

onUnmounted(() => {
    stopPolling();
});

async function save() {
    await window.agentController.saveSettings({
        cursorUserDir: cursorUserDir.value.trim() || null,
        cursorApiKey: cursorApiKey.value.trim() || null,
        claudeEnabled: claudeEnabled.value,
        claudeConfigDir: claudeConfigDir.value.trim() || null,
        preferredBrowser: preferredBrowser.value.trim() || null,
        handStartOnLaunch: handStartOnLaunch.value,
    });
    emit('saved');
    emit('close');
}

async function saveHandLaunch() {
    const settings = await window.agentController.getSettings();
    await window.agentController.saveSettings({
        ...settings,
        handStartOnLaunch: handStartOnLaunch.value,
    });
}

async function saveOpenAtLogin() {
    openAtLogin.value = await window.agentController.setOpenAtLogin(openAtLogin.value);
}

async function openLoginItems() {
    await window.agentController.openLoginItemsSettings();
}

async function createToken() {
    const label = tokenLabel.value.trim();
    if (!label) {
        return;
    }
    const created = await window.agentController.createMcpToken(label);
    mcpTokens.value = [...mcpTokens.value, created];
    tokenLabel.value = '';
    await copyToken(created.token);
}

async function revokeToken(tokenId: string) {
    await window.agentController.revokeMcpToken(tokenId);
    mcpTokens.value = mcpTokens.value.filter((entry) => entry.id !== tokenId);
}

async function copyToken(token: string) {
    await navigator.clipboard.writeText(token);
    copyNotice.value = 'Token copied';
    window.setTimeout(() => {
        copyNotice.value = '';
    }, 1500);
}

function openAppTab() {
    tab.value = 'app';
    stopPolling();
}

async function openHandTab() {
    tab.value = 'hand';
    await refreshHand();
    startPolling();
}

function startPolling() {
    stopPolling();
    pollTimer = window.setInterval(() => {
        void refreshHand();
    }, 2000);
}

function stopPolling() {
    if (pollTimer != null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
    }
}

async function refreshHand() {
    const status = await window.agentController.handGetStatus();
    handStatus.value = status;
    handStartOnLaunch.value = status.startOnLaunch;
    openAtLogin.value = await window.agentController.getOpenAtLogin();
    for (const field of status.fields) {
        if (!(field.key in envDraft) || !field.secret) {
            envDraft[field.key] = field.secret ? '' : field.value;
        }
    }
}

async function withHandMsg(
    setMsg: (text: string) => void,
    setKind: (kind: string) => void,
    fn: () => Promise<{ ok?: boolean; error?: string; message?: string } | void>,
) {
    setMsg('');
    setKind('');
    handBusy.value = true;
    try {
        const result = await fn();
        if (result && (result.ok === false || result.error)) {
            setMsg(result.error || 'Something went wrong');
            setKind('error');
        } else {
            setMsg(result?.message || 'Done');
            setKind('ok');
        }
    } catch (err) {
        setMsg(err instanceof Error ? err.message : String(err));
        setKind('error');
    } finally {
        handBusy.value = false;
        await refreshHand();
    }
}

async function saveFirstKey() {
    const key = firstOpenAi.value.trim();
    if (!key) {
        firstMsg.value = 'Paste an OpenAI API key to continue.';
        firstMsgKind.value = 'error';
        return;
    }
    await withHandMsg(
        (text) => { firstMsg.value = text; },
        (kind) => { firstMsgKind.value = kind; },
        async () => {
            await window.agentController.handSaveEnv({ OPENAI_API_KEY: key });
            const restarted = await window.agentController.handRestart();
            if (!restarted.ok) {
                return restarted;
            }
            firstOpenAi.value = '';
            return { ok: true, message: 'Key saved. Server restarted.' };
        },
    );
}

async function startHand() {
    await withHandMsg(
        (text) => { serverMsg.value = text; },
        (kind) => { serverMsgKind.value = kind; },
        async () => {
            const result = await window.agentController.handStart();
            if (!result.ok) {
                return result;
            }
            return {
                ok: true,
                message: result.already ? 'Already running.' : 'Server started.',
            };
        },
    );
}

async function stopHand() {
    await withHandMsg(
        (text) => { serverMsg.value = text; },
        (kind) => { serverMsgKind.value = kind; },
        async () => {
            await window.agentController.handStop();
            return { ok: true, message: 'Server stopped.' };
        },
    );
}

async function restartHand() {
    await withHandMsg(
        (text) => { serverMsg.value = text; },
        (kind) => { serverMsgKind.value = kind; },
        async () => {
            const result = await window.agentController.handRestart();
            if (!result.ok) {
                return result;
            }
            return { ok: true, message: 'Server restarted.' };
        },
    );
}

async function onPersonChange(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    await window.agentController.handSelectPerson(value);
    await refreshHand();
}

async function createPerson() {
    await withHandMsg(
        (text) => { vaultMsg.value = text; },
        (kind) => { vaultMsgKind.value = kind; },
        async () => {
            if (!newName.value.trim() || !newEmail.value.trim()) {
                return { ok: false, error: 'Name and email required.' };
            }
            const name = newName.value.trim();
            await window.agentController.handOnboardPerson({
                name,
                email: newEmail.value.trim(),
                role_group: 'engineering',
            });
            showOnboard.value = false;
            newName.value = '';
            newEmail.value = '';
            return { ok: true, message: `Created ${name}.` };
        },
    );
}

async function saveVault() {
    await withHandMsg(
        (text) => { vaultMsg.value = text; },
        (kind) => { vaultMsgKind.value = kind; },
        async () => {
            if (!handStatus.value?.selectedPersonId) {
                return { ok: false, error: 'Select a person first.' };
            }
            if (!vaultA3.value.trim() && !vaultHotel.value.trim()) {
                return { ok: false, error: 'Paste at least one token.' };
            }
            await window.agentController.handSaveVault(handStatus.value.selectedPersonId, {
                a3: vaultA3.value,
                hotel: vaultHotel.value,
            });
            vaultA3.value = '';
            vaultHotel.value = '';
            return { ok: true, message: 'Saved to local vault.' };
        },
    );
}

async function clearVault(serviceName: string) {
    await withHandMsg(
        (text) => { vaultMsg.value = text; },
        (kind) => { vaultMsgKind.value = kind; },
        async () => {
            if (!handStatus.value?.selectedPersonId) {
                return { ok: false, error: 'Select a person first.' };
            }
            await window.agentController.handClearVault(
                handStatus.value.selectedPersonId,
                serviceName,
            );
            return {
                ok: true,
                message: serviceName === 'a3' ? 'Cleared A3.' : 'Cleared Hotel Universe.',
            };
        },
    );
}

async function bindDevice(deviceId: string) {
    await withHandMsg(
        (text) => { deviceMsg.value = text; },
        (kind) => { deviceMsgKind.value = kind; },
        async () => {
            if (!handStatus.value?.selectedPersonId) {
                return { ok: false, error: 'Select a person first.' };
            }
            await window.agentController.handBindDevice(
                deviceId,
                handStatus.value.selectedPersonId,
            );
            return { ok: true, message: `Bound ${deviceId}.` };
        },
    );
}

async function saveEnv(restart: boolean) {
    await withHandMsg(
        (text) => { configMsg.value = text; },
        (kind) => { configMsgKind.value = kind; },
        async () => {
            await window.agentController.handSaveEnv({ ...envDraft });
            if (!restart) {
                return { ok: true, message: 'Saved. Restart to apply.' };
            }
            const result = await window.agentController.handRestart();
            if (!result.ok) {
                return result;
            }
            return { ok: true, message: 'Saved and restarted.' };
        },
    );
}

function openHandPath(which: 'env' | 'log' | 'home') {
    void window.agentController.handOpenPath(which);
}

function envPlaceholder(field: HandEnvField): string {
    if (field.secret && field.configured) {
        return 'Saved — leave blank to keep';
    }
    if (field.secret) {
        return 'Paste to set';
    }
    return field.placeholder || '';
}

function deviceLabel(device: { person_id?: string }): string {
    const personId = handStatus.value?.selectedPersonId;
    if (!device.person_id) {
        return 'unbound';
    }
    if (personId && device.person_id === personId) {
        return 'Bound to this person';
    }
    return `bound to ${device.person_id}`;
}
</script>

<style scoped>
.settings-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(31, 26, 23, 0.18);
    display: flex;
    justify-content: flex-end;
}

.settings-panel {
    width: min(420px, 100%);
    height: 100%;
    padding: 24px;
    overflow-y: auto;
    background: var(--panel);
    border-left: 1px solid var(--line);
    box-shadow: var(--shadow);
}

.settings-panel.wide {
    width: min(560px, 100%);
}

header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
}

.tabs {
    display: flex;
    gap: 8px;
    margin-bottom: 20px;
}

.tabs button {
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    padding: 6px 12px;
}

.tabs button.active {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}

h2,
h3,
h4 {
    margin: 0;
}

h2 {
    font-size: 1.25rem;
}

h3 {
    margin-bottom: 8px;
    font-size: 1rem;
}

h4 {
    font-size: 0.95rem;
}

label {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
    font-size: 0.92rem;
}

input,
select,
textarea {
    padding: 10px 12px;
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    font: inherit;
}

.hint {
    margin: 0 0 12px;
    color: var(--mute);
    font-size: 0.85rem;
    line-height: 1.4;
}

.hint code {
    font-size: 0.8rem;
}

.actions {
    margin-top: 24px;
}

.mcp-section {
    margin-top: 32px;
    padding-top: 24px;
    border-top: 1px solid var(--line);
}

.token-create {
    display: flex;
    gap: 8px;
    margin: 12px 0 16px;
}

.token-create input {
    flex: 1;
}

.token-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.token-list li {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--line);
}

.token-meta {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.token-meta code {
    font-size: 0.72rem;
    word-break: break-all;
    color: var(--mute);
}

.token-actions {
    display: flex;
    gap: 8px;
}

.copy-notice {
    margin: 8px 0 0;
    color: var(--accent);
    font-size: 0.85rem;
}

.primary,
.icon-btn,
.ghost,
button {
    border: 1px solid var(--line);
    background: #fff;
    color: var(--ink-on-light);
    padding: 8px 14px;
}

.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}

.ghost {
    background: transparent;
}

.hand-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    margin-bottom: 12px;
}

.eyebrow {
    margin: 0;
    color: var(--mute);
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
}

.pill {
    border: 1px solid var(--line);
    padding: 4px 10px;
    font-size: 0.8rem;
}

.pill.ok {
    background: #dcfce7;
    border-color: #15803d;
    color: #15803d;
}

.pill.down {
    background: #fee2e2;
    border-color: #dc2626;
    color: #dc2626;
}

.toggle {
    flex-direction: row;
    align-items: center;
    gap: 10px;
}

.toggle input {
    width: auto;
    padding: 0;
}

.card {
    margin: 16px 0;
    padding: 16px;
    border: 1px solid var(--line);
}

.row {
    display: flex;
    gap: 8px;
    align-items: center;
}

.row.between {
    justify-content: space-between;
}

.row.wrap {
    flex-wrap: wrap;
    margin-top: 8px;
}

.grow {
    flex: 1;
}

.facts {
    display: grid;
    grid-template-columns: 90px 1fr;
    gap: 6px 12px;
    margin: 12px 0;
    font-size: 0.85rem;
}

.facts dt {
    color: var(--mute);
}

.facts dd {
    margin: 0;
    word-break: break-all;
}

.msg {
    min-height: 1.2em;
    margin: 8px 0 0;
    font-size: 0.85rem;
}

.msg.ok {
    color: #15803d;
}

.msg.error {
    color: #dc2626;
}

.onboard {
    margin: 12px 0;
    padding: 12px;
    border: 1px dashed var(--line);
}

.subhead {
    margin: 16px 0 8px;
}

.device {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);
}
</style>
