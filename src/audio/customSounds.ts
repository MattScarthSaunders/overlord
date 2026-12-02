import { reactive, watch } from 'vue';
import type { CustomSoundId } from '../../electron/audio';
import { audioSettings, loadAudioSettings } from './audioSettings.js';
import { audioContext } from './engine.js';

/**
 * Sound files of the user's (Settings → Audio, the folder rune on each row),
 * played in place of the built-in sounds. Each is read once (the main process
 * hands over the bytes of the file Settings names, never any other) and kept
 * decoded; when Settings names another file, it's read again.
 */

type Entry = {
    file: string;
    /** Decoded, for the effects. */
    buffer: AudioBuffer | null;
    /** As a URL an audio element can play, for the music. */
    url: string | null;
    state: 'loading' | 'ready' | 'failed';
    done: Promise<void>;
};

const entries = new Map<CustomSoundId, Entry>();

/** Sounds whose file wouldn't play (the built-in one plays instead), for Settings to say. */
export const brokenSounds = reactive(new Set<CustomSoundId>());

const listeners = new Set<(id: CustomSoundId) => void>();

/** Hear when a sound's file changes (it's been read again, or taken away). */
export function onCustomSoundChange(listener: (id: CustomSoundId) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function load(id: CustomSoundId, file: string, as: 'buffer' | 'url'): Entry {
    const entry: Entry = { file, buffer: null, url: null, state: 'loading', done: Promise.resolve() };
    entry.done = (async () => {
        const bytes = await window.overlordApp.readSoundFile(id).catch(() => null);
        if (entries.get(id) !== entry) {
            return;
        }
        try {
            if (!bytes) {
                throw new Error('unreadable');
            }
            if (as === 'url') {
                entry.url = URL.createObjectURL(new Blob([bytes.slice().buffer]));
            } else {
                // decodeAudioData takes (and detaches) its own copy of the bytes.
                entry.buffer = await audioContext().decodeAudioData(bytes.slice().buffer);
            }
            entry.state = 'ready';
            brokenSounds.delete(id);
        } catch {
            entry.state = 'failed';
            brokenSounds.add(id);
        }
        for (const listener of listeners) {
            listener(id);
        }
    })();
    entries.set(id, entry);
    return entry;
}

function entryFor(id: CustomSoundId): Entry | null {
    const file = audioSettings.customFiles[id];
    if (!file) {
        return null;
    }
    const entry = entries.get(id);
    if (entry && entry.file === file) {
        return entry;
    }
    return load(id, file, id === 'music' ? 'url' : 'buffer');
}

/** The user's sound for this, decoded; null to play the built-in one. Waits for it to be read. */
export async function customBuffer(id: CustomSoundId): Promise<AudioBuffer | null> {
    await loadAudioSettings();
    const entry = entryFor(id);
    if (!entry) {
        return null;
    }
    await entry.done;
    return entry.buffer;
}

/**
 * The user's sound for this if it's ready now (starting to read it if not),
 * for things that can't wait: a goblin's animation frame. 'loading' while
 * it's being read.
 */
export function customBufferNow(id: CustomSoundId): AudioBuffer | null | 'loading' {
    const entry = entryFor(id);
    if (!entry) {
        return null;
    }
    return entry.state === 'loading' ? 'loading' : entry.buffer;
}

/** The user's music, as a URL to play; null for the built-in tune. */
export async function customMusicUrl(): Promise<string | null> {
    await loadAudioSettings();
    const entry = entryFor('music');
    if (!entry) {
        return null;
    }
    await entry.done;
    return entry.url;
}

// A file changed or was taken away: forget the old one and say so.
watch(() => ({ ...audioSettings.customFiles }), (files, previous) => {
    const ids = new Set([...Object.keys(files), ...Object.keys(previous)]) as Set<CustomSoundId>;
    for (const id of ids) {
        if (files[id] === previous[id]) {
            continue;
        }
        const old = entries.get(id);
        if (old?.url) {
            URL.revokeObjectURL(old.url);
        }
        entries.delete(id);
        brokenSounds.delete(id);
        if (files[id]) {
            entryFor(id);
        } else {
            for (const listener of listeners) {
                listener(id);
            }
        }
    }
});

/** Play a decoded sound file once into `out`. */
export function playBuffer(buffer: AudioBuffer, out: AudioNode) {
    const ctx = audioContext();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(out);
    source.start();
}
