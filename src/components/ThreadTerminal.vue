<template>
    <div class="terminal-panel">
        <header class="terminal-head">
            <strong :title="title">{{ title }}</strong>
            <div class="terminal-actions">
                <button type="button" class="head-btn" @click="emit('openEditor')">
                    Open in editor
                </button>
                <button
                    v-if="phase === 'open'"
                    type="button"
                    class="head-btn"
                    title="End the agent process running in this panel"
                    @click="stop"
                >
                    Stop
                </button>
                <button type="button" class="head-btn" @click="emit('close')">Close</button>
            </div>
        </header>
        <div class="terminal-body">
            <div ref="hostEl" class="terminal-host" />
            <div v-if="phase === 'connecting'" class="overlay">
                <p>Starting agent…</p>
            </div>
            <div v-else-if="phase === 'live-elsewhere'" class="overlay">
                <p>
                    This thread is already running in another terminal. Opening it here
                    too gives you two copies of the agent that won't see each other's turns.
                </p>
                <div class="overlay-actions">
                    <button type="button" class="head-btn is-primary" @click="emit('openEditor')">
                        Open in editor
                    </button>
                    <button type="button" class="head-btn" @click="connect(true)">
                        Open here anyway
                    </button>
                </div>
            </div>
            <div v-else-if="phase === 'exited'" class="overlay is-bottom">
                <p>Agent exited.</p>
                <button type="button" class="head-btn" @click="connect(false)">Restart</button>
            </div>
            <div v-else-if="phase === 'failed'" class="overlay">
                <p>{{ failure }}</p>
                <button type="button" class="head-btn" @click="connect(false)">Retry</button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { TerminalDataEvent } from '../../electron/Api.js';

const props = defineProps<{
    threadId: string;
    workspacePath: string;
    title: string;
}>();

const emit = defineEmits<{
    close: [];
    openEditor: [];
}>();

const hostEl = ref<HTMLElement | null>(null);
const phase = ref<'connecting' | 'live-elsewhere' | 'open' | 'exited' | 'failed'>('connecting');
const failure = ref('');

let term: Terminal | null = null;
let fit: FitAddon | null = null;
let resizeObserver: ResizeObserver | null = null;
const cleanups: Array<() => void> = [];
// Output that arrives while open() is in flight; replayed after the buffer
// unless the buffer already contained it.
let pending: TerminalDataEvent[] = [];
let lastSeq: number | null = null;

onMounted(async () => {
    if (!hostEl.value) {
        return;
    }
    term = new Terminal({
        fontFamily: '"SF Mono", Menlo, Monaco, "Courier New", monospace',
        fontSize: 12.5,
        lineHeight: 1.15,
        cursorBlink: true,
        scrollback: 10000,
        allowTransparency: false,
        macOptionIsMeta: true,
        theme: {
            background: '#070c09',
            foreground: '#dfe8db',
            cursor: '#9fe08a',
            cursorAccent: '#070c09',
            selectionBackground: 'rgba(120, 190, 140, 0.35)',
            black: '#0c120e',
            brightBlack: '#5d6b60',
        },
    });
    fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostEl.value);
    fitNow();

    term.onData((data) => {
        if (phase.value === 'open') {
            void window.agentController.terminalWrite(props.threadId, data);
        }
    });
    term.onResize(({ cols, rows }) => {
        if (phase.value === 'open') {
            void window.agentController.terminalResize(props.threadId, cols, rows);
        }
    });
    cleanups.push(window.agentController.onTerminalData((event) => {
        if (event.threadId !== props.threadId) {
            return;
        }
        if (lastSeq === null) {
            pending.push(event);
            return;
        }
        if (event.seq > lastSeq) {
            lastSeq = event.seq;
            term?.write(event.data);
        }
    }));
    cleanups.push(window.agentController.onTerminalExit((event) => {
        if (event.threadId === props.threadId) {
            phase.value = 'exited';
        }
    }));
    resizeObserver = new ResizeObserver(() => fitNow());
    resizeObserver.observe(hostEl.value);

    await connect(false);
});

onBeforeUnmount(() => {
    // Closing the panel leaves the agent running; Stop ends it.
    resizeObserver?.disconnect();
    for (const cleanup of cleanups) {
        cleanup();
    }
    term?.dispose();
    term = null;
});

function fitNow() {
    try {
        fit?.fit();
    } catch {
        // Host not laid out yet.
    }
}

async function connect(force: boolean) {
    if (!term) {
        return;
    }
    phase.value = 'connecting';
    lastSeq = null;
    pending = [];
    fitNow();
    try {
        const result = await window.agentController.terminalOpen(
            props.threadId,
            props.workspacePath,
            term.cols,
            term.rows,
            force,
        );
        if (!term) {
            return;
        }
        if (result.status === 'live-elsewhere') {
            phase.value = 'live-elsewhere';
            return;
        }
        term.reset();
        term.write(result.buffer);
        lastSeq = result.seq;
        for (const event of pending) {
            if (event.seq > lastSeq) {
                lastSeq = event.seq;
                term.write(event.data);
            }
        }
        pending = [];
        phase.value = 'open';
        term.focus();
    } catch (error) {
        failure.value = `Couldn't start the agent: ${error instanceof Error ? error.message : String(error)}`;
        phase.value = 'failed';
    }
}

async function stop() {
    await window.agentController.terminalClose(props.threadId);
    phase.value = 'exited';
}
</script>

<style scoped>
.terminal-panel {
    position: absolute;
    z-index: 46;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    width: min(880px, calc(100% - 24px));
    height: min(480px, calc(100% - 120px));
    border: 1px solid var(--line);
    background: #070c09;
    box-shadow: var(--shadow);
}

.terminal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 10px 8px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
}

.terminal-head strong {
    min-width: 0;
    font-size: 0.95rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.terminal-actions,
.overlay-actions {
    display: flex;
    gap: 6px;
    flex: 0 0 auto;
}

.head-btn {
    border: 1px solid var(--line);
    background: transparent;
    color: var(--ink);
    padding: 4px 10px;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
}

.head-btn.is-primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
}

.head-btn:hover {
    filter: brightness(1.15);
}

.terminal-body {
    position: relative;
    flex: 1;
    min-height: 0;
    padding: 6px 4px 4px 10px;
}

.terminal-host {
    width: 100%;
    height: 100%;
}

.overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    text-align: center;
    color: var(--mute);
    background: rgba(7, 12, 9, 0.9);
}

.overlay.is-bottom {
    inset: auto 0 0 0;
    flex-direction: row;
    padding: 10px 14px;
    background: rgba(12, 22, 16, 0.95);
    border-top: 1px solid var(--line);
}

.overlay p {
    margin: 0;
    max-width: 52ch;
    line-height: 1.45;
}
</style>
