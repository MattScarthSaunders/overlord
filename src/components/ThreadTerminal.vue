<template>
    <div ref="panelEl" class="terminal-panel">
        <canvas ref="artEl" class="scroll-art" aria-hidden="true" />
        <div class="scroll-content">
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
    </div>
</template>

<script setup lang="ts">
import '@fontsource/vt323/400.css';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { TerminalDataEvent } from '../../electron/Api.js';
import { createDimToInk } from './scroll/dimToInk.js';
import { drawScroll, parchment, scrollInk } from './scroll/scrollArt.js';

const fontFamily = '"VT323", "SF Mono", Menlo, monospace';
const fontSize = 19;

// Ink colours for the 16 ANSI slots. Everything must read on parchment, so
// "white" and the bright variants are dark inks too.
const inkTheme = {
    // Parchment RGB with zero alpha: the scroll art shows through, while the
    // minimum-contrast check still measures text against parchment.
    background: 'rgba(234, 215, 164, 0)',
    foreground: scrollInk,
    cursor: '#5a3418',
    cursorAccent: parchment,
    selectionBackground: 'rgba(150, 95, 40, 0.32)',
    selectionInactiveBackground: 'rgba(150, 95, 40, 0.2)',
    scrollbarSliderBackground: 'rgba(59, 36, 18, 0.35)',
    scrollbarSliderHoverBackground: 'rgba(59, 36, 18, 0.55)',
    scrollbarSliderActiveBackground: 'rgba(59, 36, 18, 0.7)',
    black: '#24160b',
    red: '#9a2c18',
    green: '#4d6a17',
    yellow: '#8a5a0e',
    blue: '#2c4c7c',
    magenta: '#7a2c5c',
    cyan: '#27645f',
    white: '#5e4426',
    brightBlack: '#7a6040',
    brightRed: '#b8381c',
    brightGreen: '#5f8020',
    brightYellow: '#a86d10',
    brightBlue: '#3a5f96',
    brightMagenta: '#963a72',
    brightCyan: '#2f7a73',
    brightWhite: '#3b2412',
};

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
const panelEl = ref<HTMLElement | null>(null);
const artEl = ref<HTMLCanvasElement | null>(null);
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
// Rewrites "dim" text as faded ink; reset on each (re)connect.
let ink = createDimToInk();

function redrawScroll() {
    if (panelEl.value && artEl.value) {
        drawScroll(artEl.value, panelEl.value.clientWidth, panelEl.value.clientHeight);
    }
}

onMounted(async () => {
    if (!hostEl.value) {
        return;
    }
    redrawScroll();
    // The terminal measures its cell size from the font when it opens, so the
    // pixel font has to be ready first.
    try {
        await document.fonts.load(`${fontSize}px VT323`);
    } catch {
        // Fall back to the next font in the stack.
    }
    if (!hostEl.value) {
        return;
    }
    term = new Terminal({
        fontFamily,
        fontSize,
        lineHeight: 1,
        letterSpacing: 0,
        cursorBlink: true,
        cursorStyle: 'block',
        scrollback: 10000,
        allowTransparency: true,
        macOptionIsMeta: true,
        // Agents pick colours for dark terminals (Claude sends exact RGB);
        // darken anything too faint to read on parchment.
        minimumContrastRatio: 4.5,
        theme: inkTheme,
    });
    fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostEl.value);
    // WebGL draws box-drawing characters itself as crisp pixel lines; the
    // pixel font doesn't include them.
    try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
    } catch {
        // DOM renderer fallback.
    }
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
            term?.write(ink(event.data));
        }
    }));
    cleanups.push(window.agentController.onTerminalExit((event) => {
        if (event.threadId === props.threadId) {
            phase.value = 'exited';
        }
    }));
    resizeObserver = new ResizeObserver(() => {
        redrawScroll();
        fitNow();
    });
    resizeObserver.observe(hostEl.value);
    if (panelEl.value) {
        resizeObserver.observe(panelEl.value);
    }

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
    ink = createDimToInk();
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
        term.write(ink(result.buffer));
        lastSeq = result.seq;
        for (const event of pending) {
            if (event.seq > lastSeq) {
                lastSeq = event.seq;
                term.write(ink(event.data));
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
/* Sizes below are multiples of the 3px art pixel so the frame lines up. */
.terminal-panel {
    position: absolute;
    z-index: 46;
    top: 6px;
    left: 50%;
    transform: translateX(-50%);
    width: min(900px, calc(100% - 24px));
    height: min(501px, calc(100% - 108px));
    filter: drop-shadow(0 9px 0 rgba(0, 0, 0, 0.28)) drop-shadow(0 14px 24px rgba(0, 0, 0, 0.4));
    font-family: "VT323", "SF Mono", Menlo, monospace;
    color: #3b2412;
}

.scroll-art {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
    pointer-events: none;
}

/* Writing area: inside the rolls (11 art px) and the torn edges. */
.scroll-content {
    position: absolute;
    inset: 39px 39px 36px 42px;
    display: flex;
    flex-direction: column;
}

.terminal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 0 6px;
    margin-bottom: 6px;
    border-bottom: 3px solid rgba(59, 36, 18, 0.35);
}

.terminal-head strong {
    min-width: 0;
    font-size: 1.55rem;
    font-weight: 400;
    line-height: 1;
    letter-spacing: 0.02em;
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
    border: 3px solid #3b2412;
    background: #f1e2b6;
    color: #3b2412;
    padding: 0 9px;
    height: 30px;
    font-family: inherit;
    font-size: 1.2rem;
    line-height: 1;
    cursor: pointer;
    box-shadow: inset -3px -3px 0 #cdaf72;
}

.head-btn:hover {
    background: #fbf0cc;
}

.head-btn:active {
    box-shadow: inset 3px 3px 0 #cdaf72;
}

.head-btn.is-primary {
    background: #7d2a17;
    border-color: #3b2412;
    color: #fbf0cc;
    box-shadow: inset -3px -3px 0 #55190c;
}

.terminal-body {
    position: relative;
    flex: 1;
    min-height: 0;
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
    font-size: 1.35rem;
    line-height: 1.1;
    background: rgba(234, 215, 164, 0.94);
}

.overlay.is-bottom {
    inset: auto 0 0 0;
    flex-direction: row;
    padding: 6px 12px;
    border-top: 3px solid rgba(59, 36, 18, 0.35);
}

.overlay p {
    margin: 0;
    max-width: 46ch;
}

/* xterm draws its own (ink-coloured, see theme) scrollbar; hide the native
   one underneath, which renders as a white strip on the parchment. */
.terminal-host :deep(.xterm-viewport) {
    background-color: transparent !important;
    scrollbar-width: none;
}

.terminal-host :deep(.xterm-viewport::-webkit-scrollbar) {
    display: none;
}
</style>
