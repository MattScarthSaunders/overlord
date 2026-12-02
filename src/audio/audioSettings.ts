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

/** Read the saved settings (once; later calls wait for the same read). */
export function loadAudioSettings(): Promise<void> {
    loading ??= window.overlordApp.getSettings()
        .then((settings) => {
            Object.assign(audioSettings, readAudioSettings(settings.audio));
        })
        .catch(() => {})
        .finally(() => {
            loaded = true;
        });
    return loading;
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
        void window.overlordApp.saveSettings({ audio: readAudioSettings(audioSettings) });
    }, saveAfterMs);
}, { deep: true });
