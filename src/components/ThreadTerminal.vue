<template>
    <div
        ref="dockEl"
        class="terminal-dock"
        :class="{ 'is-lowered': lowered }"
        @transitionend.self="onLowerEnd"
    >
        <div ref="panelEl" class="terminal-panel">
            <canvas ref="artEl" class="scroll-art" aria-hidden="true" />
            <!-- The bottom roll: lower the scroll over the goblins, or raise it to show them. -->
            <button
                type="button"
                class="roll-handle"
                :title="lowered ? 'Raise the scroll (show the goblins)' : 'Lower the scroll (more room)'"
                :aria-label="lowered ? 'Raise the scroll' : 'Lower the scroll'"
                :aria-pressed="lowered"
                @click="toggleLowered"
            />
            <div ref="contentEl" class="scroll-content">
                <div class="terminal-body">
                    <div ref="hostEl" class="terminal-host" />
                    <div v-if="phase === 'connecting'" class="overlay">
                        <p>Starting agent…</p>
                    </div>
                    <div v-else-if="phase === 'needs-continue'" class="overlay">
                        <p>
                            This thread was started in the Cursor editor, so the command-line
                            agent can't reopen it. A new agent can read its transcript and
                            pick up where it left off.
                        </p>
                        <div class="overlay-actions">
                            <button type="button" class="head-btn is-primary" @click="continueFromTranscript">
                                Continue from transcript
                            </button>
                            <button type="button" class="head-btn" @click="emit('openEditor')">
                                Open in editor
                            </button>
                        </div>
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
                        <RuneButton icon="restart" size="small" label="Restart the agent" @click="connect(false)" />
                    </div>
                    <div v-else-if="phase === 'failed'" class="overlay">
                        <p>{{ failure }}</p>
                        <RuneButton icon="restart" size="small" label="Retry" @click="connect(false)" />
                    </div>
                </div>
            </div>
        </div>
        <TitleBanner ref="bannerRef" class="banner" :title="title" :max-width="bannerMaxWidth" />
        <nav ref="runesEl" class="runes" aria-label="Thread actions">
            <RuneButton icon="close" label="Close (the agent keeps running)" @click="emit('close')" />
            <RuneButton
                v-if="phase === 'open'"
                icon="stop"
                label="Stop the agent"
                @click="stop"
            />
            <RuneButton
                :icon="muted ? 'muted' : 'sound'"
                :label="muted ? 'Unmute: ka-ching when this thread is done' : 'Mute this thread\'s ka-ching'"
                @click="toggleMuted"
            />
            <RuneButton icon="open" label="Open in editor" @click="emit('openEditor')" />
        </nav>
    </div>
</template>

<script setup lang="ts">
import '@fontsource/vt323/400.css';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { isThreadMuted, setThreadMuted } from '../audio/doneSound.js';
import type { TerminalDataEvent } from '../../electron/Api.js';
import RuneButton from './scroll/RuneButton.vue';
import TitleBanner from './scroll/TitleBanner.vue';
import { createDimToInk } from './scroll/dimToInk.js';
import {
    parchment,
    scrollInk,
    ScrollArt,
    scrollPixelScale,
    ScrollWinder,
} from './scroll/scrollArt.js';
import { registerScroll, unrollScroll } from './scroll/scrollMotion.js';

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
const dockEl = ref<HTMLElement | null>(null);
const contentEl = ref<HTMLElement | null>(null);
const bannerRef = ref<{ $el: HTMLElement } | null>(null);
const runesEl = ref<HTMLElement | null>(null);
const panelEl = ref<HTMLElement | null>(null);
const artEl = ref<HTMLCanvasElement | null>(null);
// The banner can be as wide as the scroll, less room for the knobs.
const bannerMaxWidth = ref(600);
const phase = ref<
    'connecting' | 'needs-continue' | 'live-elsewhere' | 'open' | 'exited' | 'failed'
>('connecting');
// The thread actually running in this panel. Starts as the goblin's thread;
// becomes the new chat if this one is continued from its transcript.
const activeThreadId = ref(props.threadId);
const failure = ref('');
// Whether this thread finishes without the done sound.
const muted = ref(false);
watch(activeThreadId, async (threadId) => {
    muted.value = await isThreadMuted(threadId);
}, { immediate: true });

async function toggleMuted() {
    const threadId = activeThreadId.value;
    const mute = !muted.value;
    muted.value = mute;
    await setThreadMuted(threadId, mute);
}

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
let art: ScrollArt | null = null;
let winder: ScrollWinder | null = null;
// While replaying saved output on (re)connect, jump the scroll into place
// instead of winding through thousands of lines.
let replaying = false;

function redrawScroll() {
    if (panelEl.value && art) {
        art.resize(panelEl.value.clientWidth, panelEl.value.clientHeight);
    }
    if (panelEl.value) {
        bannerMaxWidth.value = Math.max(150, panelEl.value.clientWidth - 120);
    }
}

/** How far the parchment has travelled, in art pixels, for a viewport line. */
function scrollOffset(viewportY: number): number {
    const screen = term?.element?.querySelector('.xterm-screen');
    const cellHeight = screen && term?.rows ? screen.clientHeight / term.rows : fontSize;
    return (viewportY * cellHeight) / scrollPixelScale;
}

function settleScroll() {
    if (term && winder) {
        winder.snap(scrollOffset(term.buffer.active.viewportY));
    }
}

onMounted(async () => {
    if (!hostEl.value) {
        return;
    }
    if (artEl.value) {
        art = new ScrollArt(artEl.value);
        winder = new ScrollWinder(art);
    }
    redrawScroll();
    // Unrolls as it opens (and rolls up as it closes: rollAway in scrollMotion).
    if (art && dockEl.value && contentEl.value) {
        const scroll = {
            art,
            content: contentEl.value,
            banner: bannerRef.value?.$el ?? null,
            runes: runesEl.value,
            // Lowered from the top of the window, then unrolled where it hangs.
            dropFrom: dockEl.value,
        };
        registerScroll(dockEl.value, scroll);
        void unrollScroll(scroll);
    }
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
        // Glide the text so it moves with the winding rolls.
        smoothScrollDuration: 120,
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

    // xterm sends a plain carriage return for Shift+Enter, which submits.
    // Send ESC+CR (Meta+Enter) instead, which agent CLIs like Claude Code
    // read as "insert a newline".
    term.attachCustomKeyEventHandler((event) => {
        if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
            if (event.type === 'keydown' && phase.value === 'open') {
                void window.overlordApp.terminalWrite(activeThreadId.value, '\x1b\r');
            }
            event.preventDefault();
            return false;
        }
        return true;
    });
    term.onData((data) => {
        if (phase.value === 'open') {
            void window.overlordApp.terminalWrite(activeThreadId.value, data);
        }
    });
    // Wind the scroll as the text moves, whether from new output or from the
    // user scrolling back through history.
    term.onScroll((viewportY) => {
        if (!replaying) {
            winder?.windTo(scrollOffset(viewportY));
        }
    });
    term.onResize(({ cols, rows }) => {
        if (phase.value === 'open') {
            void window.overlordApp.terminalResize(activeThreadId.value, cols, rows);
        }
    });
    cleanups.push(window.overlordApp.onTerminalData((event) => {
        if (event.threadId !== activeThreadId.value) {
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
    cleanups.push(window.overlordApp.onTerminalExit((event) => {
        if (event.threadId === activeThreadId.value) {
            phase.value = 'exited';
        }
    }));
    resizeObserver = new ResizeObserver(() => {
        redrawScroll();
        // Lowering or raising: fit once it settles, not on every frame (each
        // fit can resize the agent's terminal, and it redraws).
        if (!moving) {
            fitNow();
        }
        settleScroll();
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
    winder?.stop();
    for (const cleanup of cleanups) {
        cleanup();
    }
    term?.dispose();
    term = null;
});

// ----- Lowered over the goblins, or raised to show them -----
const loweredKey = 'threadScroll.lowered';
const lowered = ref(readLowered());
let moving = false;

function readLowered(): boolean {
    try {
        return localStorage.getItem(loweredKey) === '1';
    } catch {
        return false;
    }
}

function toggleLowered() {
    lowered.value = !lowered.value;
    moving = true;
    try {
        localStorage.setItem(loweredKey, lowered.value ? '1' : '0');
    } catch {
        // Just not remembered next time.
    }
}

function onLowerEnd(event: TransitionEvent) {
    if (event.propertyName !== 'height') {
        return;
    }
    moving = false;
    fitNow();
    settleScroll();
}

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
        const result = await window.overlordApp.terminalOpen(
            activeThreadId.value,
            props.workspacePath,
            term.cols,
            term.rows,
            force,
        );
        if (!term) {
            return;
        }
        if (result.status === 'continued') {
            // Already carried on in a newer chat: show that one.
            activeThreadId.value = result.threadId;
            await connect(force);
            return;
        }
        if (result.status === 'needs-continue') {
            phase.value = 'needs-continue';
            return;
        }
        if (result.status === 'live-elsewhere') {
            phase.value = 'live-elsewhere';
            return;
        }
        term.reset();
        replaying = true;
        term.write(ink(result.buffer), () => {
            replaying = false;
            settleScroll();
        });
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

async function continueFromTranscript() {
    phase.value = 'connecting';
    try {
        const { threadId } = await window.overlordApp.continueThread(
            activeThreadId.value,
            props.workspacePath,
            props.title,
        );
        activeThreadId.value = threadId;
        await connect(false);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failure.value = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
        phase.value = 'failed';
    }
}

async function stop() {
    await window.overlordApp.terminalClose(activeThreadId.value);
    phase.value = 'exited';
}
</script>

<style scoped>
/* Sizes below are multiples of the 3px art pixel so the frame lines up.
   The dock holds the banner (above), the scroll, and the rune stones tucked
   under the top roll's right end, against the paper's edge. */
.terminal-dock {
    /* From just under the top of the window (over the title bar) down to where
       the goblins stand, so the thread gets as much of the screen as it can. */
    --reach-up: calc(var(--scene-top, 0px) - 6px);
    position: absolute;
    z-index: 46;
    top: calc(-1 * var(--reach-up));
    left: 50%;
    transform: translateX(-50%);
    width: min(966px, calc(100% - 12px));
    height: calc(min(540px, 100% - 84px) + var(--reach-up));
    font-family: "VT323", "SF Mono", Menlo, monospace;
    color: #3b2412;
}

.terminal-dock.is-lowered {
    /* Down to just above the wall, over the goblins. */
    height: calc(100% + var(--reach-up) - 6px);
}

.terminal-dock {
    transition: height 0.38s cubic-bezier(0.3, 1.25, 0.5, 1);
}

/* The bottom roll (11 art pixels tall), knobs and all. */
.roll-handle {
    position: absolute;
    z-index: 2;
    left: 0;
    right: 0;
    bottom: 0;
    height: 33px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    pointer-events: auto;
}

.roll-handle:hover {
    background: linear-gradient(rgba(255, 236, 180, 0), rgba(255, 236, 180, 0.16) 30%, rgba(255, 236, 180, 0.16) 70%, rgba(255, 236, 180, 0));
}

.roll-handle:focus-visible {
    outline: 3px solid #f2cf6b;
    outline-offset: -3px;
}

.terminal-panel {
    position: absolute;
    z-index: 1;
    top: 42px;
    left: 0;
    right: 18px;
    bottom: 0;
    /* The panel's box overlaps the rune stones tucked under its roll; only the
       writing area takes the pointer. */
    pointer-events: none;
    filter: drop-shadow(0 9px 0 rgba(0, 0, 0, 0.28)) drop-shadow(0 14px 24px rgba(0, 0, 0, 0.4));
}

/* Hangs centred over the scroll, its pole just above the top roll. */
.banner {
    position: absolute;
    top: 0;
    left: calc((100% - 18px) / 2);
    transform: translateX(-50%);
    z-index: 2;
}

/* Behind the scroll (z-index 0) so the roll overlaps the top stone and its
   shadow falls on them. The paper's right edge sits 27px in from the panel's
   right; the stones start just outside it. */
.runes {
    position: absolute;
    z-index: 0;
    top: 72px;
    right: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.scroll-art {
    position: absolute;
    top: 0;
    left: 0;
    image-rendering: pixelated;
    pointer-events: none;
}

/* Writing area: inside the rolls (11 art px) and the torn edges; the top
   leaves room for the banner hanging over the roll. */
.scroll-content {
    position: absolute;
    inset: 42px 39px 36px 42px;
    display: flex;
    flex-direction: column;
    pointer-events: auto;
}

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
    /* Above xterm's own layers (its WebGL link layer is z-index 2, helpers up to 11). */
    z-index: 20;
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
