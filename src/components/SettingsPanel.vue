<template>
    <ScrollPanel title="Settings" placement="center" @close="emit('close')">
        <template #runes>
            <RuneButton
                v-if="tab === 'app'"
                icon="save"
                tone="gold"
                label="Save settings"
                @click="save"
            />
        </template>

        <nav class="tabs">
            <button type="button" :class="{ 'is-primary': tab === 'app' }" @click="openAppTab">
                App
            </button>
            <button type="button" :class="{ 'is-primary': tab === 'hand' }" @click="openHandTab">
                Local server
            </button>
            <button type="button" :class="{ 'is-primary': tab === 'overlord' }" @click="tab = 'overlord'">
                Overlord
            </button>
        </nav>

        <OverlordSetupForm v-if="tab === 'overlord'" intro />

        <template v-else-if="tab === 'app'">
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
                Save with the gold rune beside the scroll.
            </p>

            <h3>Usage orbs</h3>
            <p class="hint">
                The orbs in the bottom bar can show how much of your Claude and Cursor
                limits you've used. Each needs that tool's login, which is kept in your
                macOS keychain, so each is off until you turn it on here. When you do,
                macOS will ask you to allow it.
            </p>
            <label class="toggle">
                <input v-model="usageClaude" type="checkbox" @change="saveUsage" />
                Show Claude usage
            </label>
            <p class="hint usage-detail">
                Reads Claude Code's login from the keychain and sends it only to
                Anthropic (api.anthropic.com), the same as Claude Code's /usage.
                Needs Claude Code logged in with a Claude account.
                <span v-if="usageStatus.claude" class="usage-status">{{ usageStatus.claude }}</span>
            </p>
            <label class="toggle">
                <input v-model="usageCursor" type="checkbox" @change="saveUsage" />
                Show Cursor usage
            </label>
            <p class="hint usage-detail">
                Reads the Cursor CLI's login from the keychain and sends it only to
                Cursor (api2.cursor.sh). Needs <code>cursor-agent login</code>.
                <span v-if="usageStatus.cursor" class="usage-status">{{ usageStatus.cursor }}</span>
            </p>

            <h3>MCP access tokens</h3>
            <p class="hint">
                One token per user/connection. Once any token exists, callers must send
                <code>Authorization: Bearer &lt;token&gt;</code> to
                <code>http://127.0.0.1:7810/mcp</code>.
            </p>
            <div class="row">
                <input
                    v-model="tokenLabel"
                    type="text"
                    placeholder="Label (e.g. matthew)"
                    @keydown.enter.prevent="createToken"
                />
                <RuneButton icon="plus" size="small" tone="gold" label="Create token" @click="createToken" />
            </div>
            <ul v-if="mcpTokens.length" class="ink-list">
                <li v-for="entry in mcpTokens" :key="entry.id" class="token">
                    <div class="token-meta">
                        <span>{{ entry.label }}</span>
                        <code>{{ entry.token }}</code>
                    </div>
                    <RuneButton icon="copy" size="small" label="Copy token" @click="copyToken(entry.token)" />
                    <RuneButton icon="trash" size="small" label="Revoke token" @click="revokeToken(entry.id)" />
                </li>
            </ul>
            <p v-else class="hint">No tokens yet — MCP stays open on localhost.</p>
            <p v-if="copyNotice" class="msg ok">{{ copyNotice }}</p>
        </template>

        <template v-else>
            <div class="row between">
                <h3 class="grow">Hexi local server</h3>
                <span class="pill" :class="handStatus?.running ? 'ok' : 'down'">
                    {{ handStatus?.running ? 'Running' : 'Stopped' }}
                </span>
            </div>
            <label class="toggle">
                <input v-model="openAtLogin" type="checkbox" @change="saveOpenAtLogin" />
                Open Agent Controller at login
            </label>
            <label class="toggle">
                <input v-model="handStartOnLaunch" type="checkbox" @change="saveHandLaunch" />
                Start local server when app launches
            </label>
            <div class="row">
                <button type="button" @click="openLoginItems">Open Login Items in System Settings</button>
            </div>
            <p class="hint">
                {{
                    handStatus?.running
                        ? `Listening for pucks at ${handStatus.deviceGateway}`
                        : 'Server is stopped. Start it to accept puck connections.'
                }}
            </p>

            <section v-if="handStatus?.needsOpenAi" class="card">
                <h4>Add your OpenAI key</h4>
                <p class="hint">Needed for speech and chat on the puck. Stored in ~/.hand/.env.</p>
                <input v-model="firstOpenAi" type="password" autocomplete="off" placeholder="sk-…" />
                <div class="row">
                    <button type="button" class="is-primary" :disabled="handBusy" @click="saveFirstKey">
                        Save and continue
                    </button>
                </div>
                <p class="msg" :class="firstMsgKind">{{ firstMsg }}</p>
            </section>

            <section class="card">
                <div class="row between">
                    <h4 class="grow">Server</h4>
                    <RuneButton icon="play" size="small" label="Start server" :disabled="handBusy" @click="startHand" />
                    <RuneButton icon="stop" size="small" label="Stop server" :disabled="handBusy" @click="stopHand" />
                    <RuneButton
                        icon="restart"
                        size="small"
                        tone="gold"
                        label="Restart server"
                        :disabled="handBusy"
                        @click="restartHand"
                    />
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
                    <button type="button" @click="openHandPath('log')">Open logs</button>
                    <button type="button" @click="openHandPath('env')">Open .env</button>
                    <button type="button" @click="openHandPath('home')">Open ~/.hand</button>
                </div>
                <p class="msg" :class="serverMsgKind">{{ serverMsg }}</p>
            </section>

            <section class="card">
                <h4>Your Hexi account</h4>
                <p class="hint">Who you are, which puck is yours, and your A3 / Hotel tokens.</p>
                <div class="row end">
                    <label class="grow">
                        Person
                        <select
                            :value="handStatus?.selectedPersonId ?? ''"
                            :disabled="handBusy"
                            @change="onPersonChange"
                        >
                            <option v-if="!(handStatus?.people?.length)" value="">No people yet</option>
                            <option
                                v-for="person in handStatus?.people ?? []"
                                :key="person.id"
                                :value="person.id"
                            >
                                {{ person.name }} · {{ person.email }}
                            </option>
                        </select>
                    </label>
                    <RuneButton
                        icon="plus"
                        size="small"
                        label="Add a person"
                        :disabled="handBusy"
                        @click="showOnboard = true"
                    />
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
                        <RuneButton
                            icon="check"
                            size="small"
                            tone="gold"
                            label="Create person"
                            :disabled="handBusy"
                            @click="createPerson"
                        />
                        <RuneButton icon="close" size="small" label="Cancel" @click="showOnboard = false" />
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
                    <RuneButton
                        icon="save"
                        size="small"
                        tone="gold"
                        label="Save tokens"
                        :disabled="handBusy"
                        @click="saveVault"
                    />
                    <button type="button" :disabled="handBusy" @click="clearVault('a3')">Clear A3</button>
                    <button type="button" :disabled="handBusy" @click="clearVault('hotel')">Clear Hotel</button>
                </div>
                <p class="msg" :class="vaultMsgKind">{{ vaultMsg }}</p>

                <h4>Devices</h4>
                <p v-if="!(handStatus?.devices?.length)" class="hint">
                    {{
                        handStatus?.running
                            ? 'No devices registered yet. Point a puck at the local gateway.'
                            : 'Start the server to see devices.'
                    }}
                </p>
                <div v-for="device in handStatus?.devices ?? []" :key="device.id" class="device">
                    <div class="grow">
                        <span>{{ device.id }}</span>
                        <p class="hint">{{ deviceLabel(device) }}{{ device.online ? ' · online' : '' }}</p>
                    </div>
                    <button
                        v-if="!device.person_id && handStatus?.selectedPersonId"
                        type="button"
                        :disabled="handBusy"
                        @click="bindDevice(device.id)"
                    >
                        Bind to selected person
                    </button>
                    <span v-else-if="device.person_id === handStatus?.selectedPersonId" class="pill ok">Yours</span>
                    <span v-else class="pill down">{{ device.online ? 'Online' : 'Offline' }}</span>
                </div>
                <p class="msg" :class="deviceMsgKind">{{ deviceMsg }}</p>
            </section>

            <section class="card">
                <h4>Server configuration</h4>
                <p class="hint">
                    Machine settings in <code>~/.hand/.env</code>. Leave secret fields blank to keep the
                    current value. Restart after saving.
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
                    <RuneButton
                        icon="save"
                        size="small"
                        tone="gold"
                        label="Save configuration"
                        :disabled="handBusy"
                        @click="saveEnv(false)"
                    />
                    <button type="button" :disabled="handBusy" @click="saveEnv(true)">Save and restart</button>
                </div>
                <p class="msg" :class="configMsgKind">{{ configMsg }}</p>
            </section>
        </template>
    </ScrollPanel>
</template>

<script setup lang="ts">
import RuneButton from './scroll/RuneButton.vue';
import ScrollPanel from './scroll/ScrollPanel.vue';
import OverlordSetupForm from './overlord/OverlordSetupForm.vue';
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

const tab = ref<'app' | 'hand' | 'overlord'>('app');
const cursorUserDir = ref('');
const cursorApiKey = ref('');
const claudeEnabled = ref(true);
const claudeConfigDir = ref('');
const preferredBrowser = ref('');
const handStartOnLaunch = ref(false);
const usageClaude = ref(false);
const usageCursor = ref(false);
// What each orb reads now, shown under its toggle.
const usageStatus = reactive<{ claude: string; cursor: string }>({ claude: '', cursor: '' });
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
    usageClaude.value = settings.usageClaude === true;
    usageCursor.value = settings.usageCursor === true;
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
        usageClaude: usageClaude.value,
        usageCursor: usageCursor.value,
    });
    emit('saved');
    emit('close');
}

/** The usage toggles take effect at once (the user's explicit opt-in). */
async function saveUsage() {
    const settings = await window.agentController.getSettings();
    await window.agentController.saveSettings({
        ...settings,
        usageClaude: usageClaude.value,
        usageCursor: usageCursor.value,
    });
    // The bar refreshes its orbs; show what they found here too.
    window.dispatchEvent(new Event('agent-controller:usage-settings'));
    usageStatus.claude = usageClaude.value ? 'Checking…' : '';
    usageStatus.cursor = usageCursor.value ? 'Checking…' : '';
    const usage = await window.agentController.getUsageLimits();
    for (const entry of usage) {
        const on = entry.provider === 'claude' ? usageClaude.value : usageCursor.value;
        const text = !on
            ? ''
            : entry.error
                ? entry.error
                : `Working: ${entry.meters.map((meter) => `${meter.label} ${meter.usedPercent === null ? '?' : Math.round(meter.usedPercent)}% used`).join(', ')}`;
        usageStatus[entry.provider] = text;
    }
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
.usage-detail {
    margin-top: -4px;
    margin-left: 26px;
}

.usage-status {
    display: block;
    margin-top: 4px;
    color: var(--ink);
}

.tabs {
    display: flex;
    gap: 9px;
}

.row {
    display: flex;
    align-items: center;
    gap: 9px;
}

.row.wrap {
    flex-wrap: wrap;
}

.row.end {
    align-items: flex-end;
}

.grow {
    flex: 1;
    min-width: 0;
}

.row h3,
.row h4 {
    margin: 0;
}

.card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 9px 12px 12px;
    border: 3px dashed rgba(59, 36, 18, 0.35);
    background: rgba(255, 248, 225, 0.25);
}

.token {
    display: flex;
    align-items: center;
    gap: 9px;
}

.token-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.token-meta code {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 1.05rem;
}

.facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 3px 12px;
    margin: 0;
}

.facts dt {
    color: #7a5a36;
}

.facts dd {
    margin: 0;
    word-break: break-all;
}

.msg:empty {
    display: none;
}

.msg.ok {
    color: #3d6b2a;
}

.msg.error {
    color: #7d2a17;
}

.onboard {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding-left: 12px;
    border-left: 3px solid rgba(59, 36, 18, 0.35);
}

.device {
    display: flex;
    align-items: center;
    gap: 9px;
}
</style>
