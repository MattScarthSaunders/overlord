import { readonly, ref, watch } from 'vue';
import campfireLoop from '../assets/music/goblin-campfire-loop.mp3';
import { appRevealed } from '../loading/LoadingScreen.js';
import { audioSettings, loadAudioSettings, volumeOf } from './audioSettings.js';
import { customMusicUrl, onCustomSoundChange } from './customSounds.js';
import { audioContext } from './engine.js';

/**
 * The camp's music: plays through once as the app opens (or round forever,
 * with "Loop music" on in Settings → Audio). An audio element streams it,
 * rather than decoding all of it into memory, and plays through a gain in the
 * audio graph so its volume can glide (fades run on the audio thread, so they
 * stay smooth while the window's hidden and its timers are slowed).
 */

let track: HTMLAudioElement | null = null;
let gain: GainNode | null = null;
const playing = ref(false);
/** Paused by fading away (not by the user): play again on return. */
let pausedAway = false;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;

/** Whether the music is playing now. */
export const musicPlaying = readonly(playing);

// Moving a slider: quick. Leaving or coming back to the app: a slow fade.
const sliderGlide = 0.05;
const fadeGlide = 0.45;
const fadeOutMs = 2000;

function ensureTrack(): HTMLAudioElement {
    if (track) {
        return track;
    }
    track = new Audio(campfireLoop);
    track.preload = 'auto';
    track.addEventListener('play', () => {
        playing.value = true;
    });
    track.addEventListener('pause', () => {
        playing.value = pausedAway;
    });
    track.addEventListener('ended', () => {
        playing.value = false;
    });
    const ctx = audioContext();
    gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(track).connect(gain);
    gain.connect(ctx.destination);
    apply(sliderGlide);
    return track;
}

function away(): boolean {
    return audioSettings.music.fadeWhenAway && document.visibilityState !== 'visible';
}

function apply(glide: number) {
    if (!track || !gain) {
        return;
    }
    track.loop = audioSettings.music.loop;
    const ctx = audioContext();
    gain.gain.setTargetAtTime(away() ? 0 : volumeOf('music'), ctx.currentTime, glide);
    if (pauseTimer) {
        clearTimeout(pauseTimer);
        pauseTimer = null;
    }
    if (away()) {
        // Once it's faded out, pause: it picks up where it was on return.
        if (!track.paused) {
            pauseTimer = setTimeout(() => {
                pauseTimer = null;
                if (track && away() && !track.paused) {
                    pausedAway = true;
                    track.pause();
                }
            }, fadeOutMs);
        }
    } else if (pausedAway) {
        pausedAway = false;
        void track.play().catch(() => {});
    }
}

watch(audioSettings, () => apply(sliderGlide), { deep: true });
document.addEventListener('visibilitychange', () => apply(fadeGlide));

/** Point the track at the user's music, or the built-in tune. */
async function chooseSource(music: HTMLAudioElement) {
    const source = (await customMusicUrl()) ?? campfireLoop;
    if (music.src !== source && music.getAttribute('src') !== source) {
        music.src = source;
    }
}

// The music file changed: if it's playing, switch to the new one from the start.
onCustomSoundChange((id) => {
    if (id !== 'music' || !track) {
        return;
    }
    const wasPlaying = playing.value;
    void chooseSource(track).then(() => {
        if (wasPlaying) {
            void playMusic();
        }
    });
});

/** Play from the start. */
export async function playMusic() {
    const music = ensureTrack();
    await chooseSource(music);
    pausedAway = false;
    music.currentTime = 0;
    try {
        await music.play();
    } catch (error) {
        console.warn('[music] could not play', error);
    }
}

export function stopMusic() {
    if (!track) {
        return;
    }
    pausedAway = false;
    track.pause();
    track.currentTime = 0;
}

/** Start the music once the loading screen lifts (called once, at startup). */
export async function startMusicAtLaunch() {
    await loadAudioSettings();
    await new Promise<void>((resolve) => {
        const stop = watch(appRevealed, (revealed) => {
            if (revealed) {
                queueMicrotask(() => stop());
                resolve();
            }
        }, { immediate: true });
    });
    await playMusic();
}
