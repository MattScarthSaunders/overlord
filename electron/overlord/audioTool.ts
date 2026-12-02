import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
    audioFileExtensions,
    readAudioSettings,
    soundEffectChannel,
    soundEffectIds,
    soundEffectInfo,
    type AudioSettings,
    type CustomSoundId,
    type SoundEffectId,
} from '../audio.js';

/**
 * The overlord's view of Settings → Audio, and his way of changing it: in the
 * same words and units as the tab (volumes in %, sounds by id with their
 * names), so "turn the ka-ching down to 40%" maps straight onto a change.
 */

const percent = (description: string) => ({ type: 'number', minimum: 0, maximum: 100, description });
const flag = (description: string) => ({ type: 'boolean', description });

const soundList = soundEffectIds
    .map((id) => `${id} (${soundEffectInfo[id].label}: ${soundEffectInfo[id].about.toLowerCase()})`)
    .join('; ');

export const audioToolSchema = {
    type: 'object',
    properties: {
        masterVolume: percent('Master volume, 0-100'),
        muteAll: flag('Mute every sound and the music'),
        musicVolume: percent('Music volume, 0-100'),
        musicMuted: flag('Mute the music'),
        loopMusic: flag('Play the music forever instead of once'),
        fadeMusicWhenAway: flag('Fade the music out while the app is out of view'),
        effectsVolume: percent('Volume of all sound effects (clicks, goblins, level up, job done, goblins at work), 0-100'),
        effectsMuted: flag('Mute all sound effects'),
        ambienceVolume: percent('Volume of all ambience (forest, fire, graveyard), 0-100'),
        ambienceMuted: flag('Mute all ambience'),
        sounds: {
            type: 'object',
            description: `One sound's own volume or mute, keyed by its id. The sounds: ${soundList}.`,
            additionalProperties: {
                type: 'object',
                properties: {
                    volume: percent('This sound\'s own volume, 0-100'),
                    muted: flag('Mute just this sound'),
                },
            },
        },
        soundFiles: {
            type: 'object',
            description: 'Play a sound file of the user\'s instead of a built-in sound, keyed by sound id, or "music" for the music: '
                + `an absolute or ~/ path to an existing ${audioFileExtensions.join('/')} file, or null to go back to the built-in sound.`,
            additionalProperties: { type: ['string', 'null'] },
        },
    },
};

/** The audio settings as the overlord sees them: the keys he changes them with. */
export function audioView(audio: AudioSettings) {
    const pct = (volume: number) => Math.round(volume * 100);
    return {
        masterVolume: pct(audio.master),
        muteAll: audio.muted,
        musicVolume: pct(audio.music.volume),
        musicMuted: audio.music.muted,
        loopMusic: audio.music.loop,
        fadeMusicWhenAway: audio.music.fadeWhenAway,
        musicFile: audio.customFiles.music ?? null,
        effectsVolume: pct(audio.sounds.volume),
        effectsMuted: audio.sounds.muted,
        ambienceVolume: pct(audio.ambience.volume),
        ambienceMuted: audio.ambience.muted,
        sounds: Object.fromEntries(soundEffectIds.map((id) => [id, {
            name: soundEffectInfo[id].label,
            about: soundEffectInfo[id].about,
            channel: soundEffectChannel[id] === 'sounds' ? 'effects' : 'ambience',
            volume: pct(audio.effects[id].volume),
            muted: !audio.effects[id].enabled,
            file: audio.customFiles[id] ?? null,
        }])),
    };
}

/** Apply the overlord's change to the audio settings; what changed, in words. */
export async function changeAudio(
    current: AudioSettings,
    args: Record<string, unknown>,
): Promise<{ next: AudioSettings; changed: string[] }> {
    const next = readAudioSettings(current);
    const changed: string[] = [];
    const volume = (key: string, set: (value: number) => void, label: string) => {
        if (!(key in args)) {
            return;
        }
        const value = args[key];
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
            throw new Error(`${key} must be a number from 0 to 100`);
        }
        set(Math.round(value) / 100);
        changed.push(`${label} ${Math.round(value)}%`);
    };
    const toggle = (key: string, set: (value: boolean) => void, on: string, off: string) => {
        if (!(key in args)) {
            return;
        }
        const value = args[key];
        if (typeof value !== 'boolean') {
            throw new Error(`${key} must be true or false`);
        }
        set(value);
        changed.push(value ? on : off);
    };

    volume('masterVolume', (v) => { next.master = v; }, 'master');
    toggle('muteAll', (v) => { next.muted = v; }, 'muted everything', 'unmuted everything');
    volume('musicVolume', (v) => { next.music.volume = v; }, 'music');
    toggle('musicMuted', (v) => { next.music.muted = v; }, 'muted the music', 'unmuted the music');
    toggle('loopMusic', (v) => { next.music.loop = v; }, 'music loops', 'music plays once');
    toggle('fadeMusicWhenAway', (v) => { next.music.fadeWhenAway = v; }, 'music fades when away', 'music keeps playing when away');
    volume('effectsVolume', (v) => { next.sounds.volume = v; }, 'sound effects');
    toggle('effectsMuted', (v) => { next.sounds.muted = v; }, 'muted sound effects', 'unmuted sound effects');
    volume('ambienceVolume', (v) => { next.ambience.volume = v; }, 'ambience');
    toggle('ambienceMuted', (v) => { next.ambience.muted = v; }, 'muted ambience', 'unmuted ambience');

    if (args.sounds !== undefined) {
        for (const [id, change] of Object.entries(record(args.sounds, 'sounds'))) {
            const effect = soundId(id);
            const { label } = soundEffectInfo[effect];
            const fields = record(change, `sounds.${id}`);
            if ('volume' in fields) {
                const value = fields.volume;
                if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
                    throw new Error(`sounds.${id}.volume must be a number from 0 to 100`);
                }
                next.effects[effect].volume = Math.round(value) / 100;
                changed.push(`${label} ${Math.round(value)}%`);
            }
            if ('muted' in fields) {
                if (typeof fields.muted !== 'boolean') {
                    throw new Error(`sounds.${id}.muted must be true or false`);
                }
                next.effects[effect].enabled = !fields.muted;
                changed.push(`${fields.muted ? 'muted' : 'unmuted'} ${label}`);
            }
        }
    }

    if (args.soundFiles !== undefined) {
        for (const [id, file] of Object.entries(record(args.soundFiles, 'soundFiles'))) {
            const target: CustomSoundId = id === 'music' ? 'music' : soundId(id);
            const label = target === 'music' ? 'the music' : soundEffectInfo[target].label;
            if (file === null || file === '') {
                delete next.customFiles[target];
                changed.push(`${label} back to the built-in sound`);
                continue;
            }
            if (typeof file !== 'string') {
                throw new Error(`soundFiles.${id} must be a file path or null`);
            }
            const resolved = await soundFile(file);
            next.customFiles[target] = resolved;
            changed.push(`${label} plays ${path.basename(resolved)}`);
        }
    }

    if (!changed.length) {
        throw new Error('No audio settings given to change.');
    }
    return { next, changed };
}

function record(value: unknown, key: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${key} must be an object`);
    }
    return value as Record<string, unknown>;
}

function soundId(id: string): SoundEffectId {
    if (!(soundEffectIds as readonly string[]).includes(id)) {
        throw new Error(`No sound called ${id}. The sounds are: ${soundEffectIds.join(', ')}.`);
    }
    return id as SoundEffectId;
}

/** A sound file of the user's: it has to be there, and be audio the app can play. */
async function soundFile(file: string): Promise<string> {
    const expanded = file.trim().replace(/^~(?=$|\/)/, os.homedir());
    if (!path.isAbsolute(expanded)) {
        throw new Error('Give the sound file as an absolute path or ~/path.');
    }
    const extension = path.extname(expanded).slice(1).toLowerCase();
    if (!audioFileExtensions.includes(extension)) {
        throw new Error(`That isn't a sound file the app can play (${audioFileExtensions.join(', ')}).`);
    }
    const stat = await fs.stat(expanded).catch(() => null);
    if (!stat?.isFile()) {
        throw new Error(`There's no file at ${expanded}.`);
    }
    if (stat.size > 64 * 1024 * 1024) {
        throw new Error('That file is over 64 MB, too big to play.');
    }
    return expanded;
}
