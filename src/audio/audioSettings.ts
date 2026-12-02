import { reactive, watch } from 'vue';
import {
    channelVolume,
    defaultAudioSettings,
    effectVolume,
    readAudioSettings,
    type AudioChannel,
    type AudioSettings,
    type SoundEffectId,
} from '../../electron/audio';

/**
 * The audio settings, live: the Audio tab changes them in place, the players
 * follow at once, and they're saved a moment after the last change (so a
 * dragged slider doesn't write the store on every step).
 */
export const audioSettings = reactive<AudioSettings>(readAudioSettings(defaultAudioSettings));

const saveAfterMs = 300;
let loading: Promise<void> | null = null;
let loaded = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** The settings as last read or saved: only a change from these is saved. */
let savedJson = '';

/** Read the saved settings (once; later calls wait for the same read). */
export function loadAudioSettings(): Promise<void> {
    loading ??= window.overlordApp.getSettings()
        .then((settings) => {
            take(settings.audio);
        })
        .catch(() => {})
        .finally(() => {
            loaded = true;
        });
    return loading;
}

/**
 * Read them again: they were changed elsewhere (the overlord). Taken in
 * place, so whatever is playing follows; not saved back.
 */
export async function reloadAudioSettings(): Promise<void> {
    await loadAudioSettings();
    const settings = await window.overlordApp.getSettings().catch(() => null);
    if (settings) {
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
        }
        take(settings.audio);
    }
}

function take(saved: unknown) {
    const next = readAudioSettings(saved);
    savedJson = JSON.stringify(next);
    Object.assign(audioSettings, next);
}

/** How loud a channel plays now, 0 to 1. */
export function volumeOf(channel: AudioChannel): number {
    return channelVolume(audioSettings, channel);
}

/** How loud an effect plays now, 0 to 1 (0 when it's off). */
export function effectLevel(effect: SoundEffectId): number {
    return effectVolume(audioSettings, effect);
}

watch(audioSettings, () => {
    if (!loaded) {
        return;
    }
    if (saveTimer) {
        clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(() => {
        saveTimer = null;
        const audio = readAudioSettings(audioSettings);
        const json = JSON.stringify(audio);
        if (json === savedJson) {
            return;
        }
        savedJson = json;
        void window.overlordApp.saveSettings({ audio });
    }, saveAfterMs);
}, { deep: true });
