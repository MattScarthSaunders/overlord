/**
 * The app's audio settings, shared by the main process (which keeps them) and
 * the page (which plays the sound). A sound plays at master × its channel ×
 * its own volume, and is silent when any of them is muted or off.
 */

export type AudioChannel = 'music' | 'sounds' | 'ambience';

/** The sounds that can each be turned off or made quieter (Settings → Audio → Sound effects). */
export const soundEffectIds = [
    'click', 'goblin', 'levelUp', 'threadDone',
    'workRead', 'workThink', 'workChop', 'workAnvil', 'workWeld', 'workWrite',
    'fire', 'forest', 'graveyard',
] as const;
export type SoundEffectId = typeof soundEffectIds[number];

/** The goblins' jobs (their work animations), and the effect each one's sound is. */
export const workEffect: Record<string, SoundEffectId> = {
    read: 'workRead',
    think: 'workThink',
    chop: 'workChop',
    anvil: 'workAnvil',
    weld: 'workWeld',
    write: 'workWrite',
};

/** Everything that can play a sound file of the user's in place of its own. */
export type CustomSoundId = SoundEffectId | 'music';

export function isCustomSoundId(value: unknown): value is CustomSoundId {
    return value === 'music' || (soundEffectIds as readonly unknown[]).includes(value);
}

/** What each sound is called in Settings → Audio, and what it is (for its tooltip, and the overlord). */
export const soundEffectInfo: Record<SoundEffectId, { label: string; about: string }> = {
    click: { label: 'Clicks', about: 'A click on buttons' },
    goblin: { label: 'Goblins', about: 'A goblin\'s "hmm?", "eh?", "ahh" or "ooh!" when you click it' },
    levelUp: { label: 'Level up', about: 'A trumpet salute when you level up' },
    threadDone: { label: 'Job done', about: 'A ka-ching when a thread is done and waiting on you' },
    workRead: { label: 'Reading', about: 'Pages turning' },
    workThink: { label: 'Thinking', about: 'A "hmm", then the idea arriving' },
    workChop: { label: 'Chopping', about: 'The axe biting and the logs falling' },
    workAnvil: { label: 'Anvil', about: 'The hammer on hot iron' },
    workWeld: { label: 'Welding', about: 'The torch\'s buzzing, crackling arc' },
    workWrite: { label: 'Writing', about: 'A quill scratching, and a dip in the ink' },
    forest: { label: 'Forest', about: 'Wind and rustling leaves' },
    fire: { label: 'Fire', about: 'Crackling, while a campfire is on screen' },
    graveyard: { label: 'Graveyard', about: 'Owls and an eerie wind, while a graveyard at its biggest is on screen' },
};

/** The kinds of sound file a sound or the music can be swapped for. */
export const audioFileExtensions = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'aif', 'aiff', 'caf', 'webm'];

/** Which channel each effect plays on. */
export const soundEffectChannel: Record<SoundEffectId, Exclude<AudioChannel, 'music'>> = {
    click: 'sounds',
    goblin: 'sounds',
    levelUp: 'sounds',
    threadDone: 'sounds',
    workRead: 'sounds',
    workThink: 'sounds',
    workChop: 'sounds',
    workAnvil: 'sounds',
    workWeld: 'sounds',
    workWrite: 'sounds',
    fire: 'ambience',
    forest: 'ambience',
    graveyard: 'ambience',
};

export type ChannelSettings = { muted: boolean; volume: number };
export type EffectSettings = { enabled: boolean; volume: number };

export type AudioSettings = {
    /** Mute everything. */
    muted: boolean;
    /** 0 to 1, over every channel. */
    master: number;
    music: ChannelSettings & {
        /** Play the music round forever; off, it plays through once at startup. */
        loop: boolean;
        /** Fade out (and pause) while the app isn't in view; fade back in on return. */
        fadeWhenAway: boolean;
    };
    /** Sound effects: clicks, goblins, trumpets, the ka-ching, goblins at work. */
    sounds: ChannelSettings;
    /** The camp's background: fire, forest, graveyard. */
    ambience: ChannelSettings;
    effects: Record<SoundEffectId, EffectSettings>;
    /** Sound files of the user's, played in place of the built-in sound (or music). */
    customFiles: Partial<Record<CustomSoundId, string>>;
};

// Each effect's own volume on a first run: the busy, repetitive sounds (the
// goblins at work, the ambience) sit well under the ones that mean something.
const defaultEffectVolume: Record<SoundEffectId, number> = {
    click: 1,
    goblin: 1,
    levelUp: 1,
    threadDone: 1,
    workRead: 0.35,
    workThink: 0.35,
    workChop: 0.55,
    workAnvil: 0.3,
    workWeld: 0.3,
    workWrite: 1,
    forest: 0.05,
    fire: 0.05,
    graveyard: 0.05,
};

export const defaultAudioSettings: AudioSettings = {
    muted: false,
    master: 0.8,
    music: { muted: false, volume: 0.15, loop: false, fadeWhenAway: true },
    sounds: { muted: false, volume: 0.7 },
    ambience: { muted: false, volume: 0.7 },
    effects: Object.fromEntries(soundEffectIds.map((id) => [id, { enabled: true, volume: defaultEffectVolume[id] }])) as AudioSettings['effects'],
    customFiles: {},
};

/** Saved audio settings made whole and in range; anything missing or odd is the default. */
export function readAudioSettings(saved: unknown): AudioSettings {
    const obj = (value: unknown): Record<string, unknown> =>
        value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const level = (value: unknown, fallback: number) =>
        typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
    const channel = (value: unknown, fallback: ChannelSettings): ChannelSettings => ({
        muted: obj(value).muted === true,
        volume: level(obj(value).volume, fallback.volume),
    });
    const root = obj(saved);
    const effects = obj(root.effects);
    const d = defaultAudioSettings;
    // Before effects had their own settings, the done sound's were here.
    const oldDone = obj(root.doneSound);
    const customFiles: AudioSettings['customFiles'] = {};
    for (const [id, file] of Object.entries(obj(root.customFiles))) {
        if (isCustomSoundId(id) && typeof file === 'string' && file.trim()) {
            customFiles[id] = file;
        }
    }
    // And the ka-ching's own file, before any sound could have one.
    const oldFile = root.doneSoundFile ?? oldDone.file;
    if (!customFiles.threadDone && typeof oldFile === 'string' && oldFile.trim()) {
        customFiles.threadDone = oldFile;
    }
    return {
        muted: root.muted === true,
        master: level(root.master, d.master),
        music: {
            ...channel(root.music, d.music),
            loop: obj(root.music).loop === true,
            fadeWhenAway: typeof obj(root.music).fadeWhenAway === 'boolean'
                ? obj(root.music).fadeWhenAway as boolean
                : d.music.fadeWhenAway,
        },
        sounds: channel(root.sounds, d.sounds),
        ambience: channel(root.ambience, d.ambience),
        effects: Object.fromEntries(soundEffectIds.map((id) => {
            const saved = obj(effects[id]);
            const enabled = id === 'threadDone' && effects[id] === undefined
                ? oldDone.enabled !== false
                : saved.enabled !== false;
            return [id, { enabled, volume: level(saved.volume, d.effects[id].volume) }];
        })) as AudioSettings['effects'],
        customFiles,
    };
}

/** How loud a channel plays, 0 to 1. */
export function channelVolume(settings: AudioSettings, channel: AudioChannel): number {
    const part = settings[channel];
    if (settings.muted || part.muted) {
        return 0;
    }
    return settings.master * part.volume;
}

/** How loud an effect plays, 0 to 1 (0 when it's off). */
export function effectVolume(settings: AudioSettings, effect: SoundEffectId): number {
    const own = settings.effects[effect];
    if (!own.enabled) {
        return 0;
    }
    return channelVolume(settings, soundEffectChannel[effect]) * own.volume;
}
