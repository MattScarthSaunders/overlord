<template>
    <div class="audio">
        <nav class="tabs sub-tabs">
            <button type="button" :class="{ 'is-primary': view === 'volume' }" @click="view = 'volume'">
                Volume
            </button>
            <button type="button" :class="{ 'is-primary': view === 'effects' }" @click="view = 'effects'">
                Sound effects
            </button>
        </nav>
        <p class="hint">
            Changes here take effect at once and are kept straight away. The folder rune
            plays a sound file of yours instead.
        </p>

        <template v-if="view === 'volume'">
            <div class="mixer">
                <template v-for="row in volumeRows" :key="row.id">
                    <span class="mixer-name" :class="{ 'is-off': row.silent() }">{{ row.label }}</span>
                    <input
                        v-model.number="row.settings()[row.key]"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        :class="{ 'is-off': row.silent() }"
                        :aria-label="`${row.label} volume`"
                    />
                    <span class="mixer-value" :class="{ 'is-off': row.silent() }">{{ percent(row.settings()[row.key]) }}</span>
                    <RuneButton
                        :icon="row.muted() ? 'muted' : 'sound'"
                        size="small"
                        :label="row.muted() ? `Unmute ${row.name}` : `Mute ${row.name}`"
                        @click="row.toggle()"
                    />
                    <template v-if="row.id === 'music'">
                        <RuneButton
                            icon="folder"
                            size="small"
                            :tone="audioSettings.customFiles.music ? 'gold' : 'cyan'"
                            :label="folderLabel('music')"
                            @click="chooseFile('music')"
                        />
                        <RuneButton
                            v-if="audioSettings.customFiles.music"
                            icon="restart"
                            size="small"
                            label="Back to the campfire tune"
                            @click="useBuiltIn('music')"
                        />
                        <span v-else />
                    </template>
                    <template v-else>
                        <span />
                        <span />
                    </template>
                </template>
            </div>

            <div class="options">
                <p v-if="brokenSounds.has('music')" class="msg error">
                    {{ fileName('music') }} wouldn't play, so the campfire tune plays instead.
                </p>
                <label class="toggle">
                    <input v-model="audioSettings.music.loop" type="checkbox" />
                    Loop music (off: it plays through once when the app opens)
                </label>
                <label class="toggle">
                    <input v-model="audioSettings.music.fadeWhenAway" type="checkbox" />
                    Fade the music out while the app's out of view, and back in when you return
                </label>
                <div class="row">
                    <button v-if="musicPlaying" type="button" @click="stopMusic">Stop the music</button>
                    <button v-else type="button" @click="playMusic">Play the music</button>
                </div>
            </div>
        </template>

        <template v-else>
            <div class="mixer has-play">
                <template v-for="group in effectGroups" :key="group.title">
                    <h4 class="mixer-group">{{ group.title }}</h4>
                    <template v-for="effect in group.effects" :key="effect.id">
                        <span
                            class="mixer-name"
                            :class="{ 'is-off': !audioSettings.effects[effect.id].enabled }"
                            :title="effect.about"
                        >{{ effect.label }}</span>
                        <input
                            v-model.number="audioSettings.effects[effect.id].volume"
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            :class="{ 'is-off': !audioSettings.effects[effect.id].enabled }"
                            :aria-label="`${effect.label} volume`"
                        />
                        <span class="mixer-value" :class="{ 'is-off': !audioSettings.effects[effect.id].enabled }">
                            {{ percent(audioSettings.effects[effect.id].volume) }}
                        </span>
                        <RuneButton
                            :icon="audioSettings.effects[effect.id].enabled ? 'sound' : 'muted'"
                            size="small"
                            :label="audioSettings.effects[effect.id].enabled ? `Mute ${effect.label.toLowerCase()}` : `Unmute ${effect.label.toLowerCase()}`"
                            @click="audioSettings.effects[effect.id].enabled = !audioSettings.effects[effect.id].enabled"
                        />
                        <RuneButton
                            icon="folder"
                            size="small"
                            :tone="audioSettings.customFiles[effect.id] ? 'gold' : 'cyan'"
                            :label="folderLabel(effect.id)"
                            @click="chooseFile(effect.id)"
                        />
                        <RuneButton
                            v-if="audioSettings.customFiles[effect.id]"
                            icon="restart"
                            size="small"
                            label="Back to the built-in sound"
                            @click="useBuiltIn(effect.id)"
                        />
                        <span v-else />
                        <button type="button" class="play" @click="play(effect.id)">
                            {{ previewing === effect.id ? 'Stop' : 'Play' }}
                        </button>
                    </template>
                </template>
            </div>

            <div class="options">
                <p v-for="group in effectGroups.filter((g) => silent(g.channel))" :key="group.title" class="hint">
                    {{ group.title }} are muted or at nothing on the Volume tab, so they're silent.
                </p>
                <p v-for="id in brokenEffects" :key="id" class="msg error">
                    {{ fileName(id) }} wouldn't play, so the built-in sound plays instead. Try an mp3, wav or m4a.
                </p>
                <p class="hint">
                    Goblins at work are heard only while they're on screen. Mute a single
                    thread's job done sound with the speaker rune on its scroll.
                </p>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { workEffect, type AudioChannel, type CustomSoundId, type SoundEffectId } from '../../electron/audio';
import type { GoblinWorkClipId } from '../assets/goblin-scout/GoblinSheet.js';
import { previewAmbience } from '../audio/ambience.js';
import { audioSettings, loadAudioSettings, volumeOf } from '../audio/audioSettings.js';
import { brokenSounds, customBuffer } from '../audio/customSounds.js';
import { previewDoneSound } from '../audio/doneSound.js';
import { musicPlaying, playMusic, stopMusic } from '../audio/music.js';
import { previewEffect, previewWork } from '../audio/play.js';
import { click, goblinEh, levelUp } from '../audio/sfx.js';
import RuneButton from './scroll/RuneButton.vue';

const view = ref<'volume' | 'effects'>('volume');

/** The Volume tab's rows: what each slider sets, and what its speaker mutes. */
const volumeRows = [
    {
        id: 'master',
        label: 'Master',
        name: 'everything',
        settings: () => audioSettings as unknown as Record<string, number>,
        key: 'master',
        muted: () => audioSettings.muted,
        silent: () => audioSettings.muted,
        toggle: () => { audioSettings.muted = !audioSettings.muted; },
    },
    ...([
        { id: 'music', label: 'Music', name: 'music' },
        { id: 'sounds', label: 'Effects', name: 'sound effects' },
        { id: 'ambience', label: 'Ambience', name: 'ambience' },
    ] as const).map((channel) => ({
        ...channel,
        settings: () => audioSettings[channel.id] as unknown as Record<string, number>,
        key: 'volume',
        muted: () => audioSettings[channel.id].muted,
        silent: () => silent(channel.id),
        toggle: () => { audioSettings[channel.id].muted = !audioSettings[channel.id].muted; },
    })),
];

type AmbienceId = 'fire' | 'forest' | 'graveyard';
const ambienceIds: readonly SoundEffectId[] = ['fire', 'forest', 'graveyard'];

const effectGroups: Array<{
    channel: AudioChannel;
    title: string;
    effects: Array<{ id: SoundEffectId; label: string; about: string }>;
}> = [
    {
        channel: 'sounds',
        title: 'Sound effects',
        effects: [
            { id: 'click', label: 'Clicks', about: 'A click on buttons' },
            { id: 'goblin', label: 'Goblins', about: 'A goblin\'s "hmm?", "eh?", "ahh" or "ooh!" when you click it' },
            { id: 'levelUp', label: 'Level up', about: 'A trumpet salute when you level up' },
            { id: 'threadDone', label: 'Job done', about: 'A ka-ching when a thread is done and waiting on you' },
        ],
    },
    {
        channel: 'sounds',
        title: 'Goblins at work',
        effects: [
            { id: 'workRead', label: 'Reading', about: 'Pages turning' },
            { id: 'workThink', label: 'Thinking', about: 'A "hmm", then the idea arriving' },
            { id: 'workChop', label: 'Chopping', about: 'The axe biting and the logs falling' },
            { id: 'workAnvil', label: 'Anvil', about: 'The hammer on hot iron' },
            { id: 'workWeld', label: 'Welding', about: 'The torch\'s buzzing, crackling arc' },
            { id: 'workWrite', label: 'Writing', about: 'A quill scratching, and a dip in the ink' },
        ],
    },
    {
        channel: 'ambience',
        title: 'Ambience',
        effects: [
            { id: 'forest', label: 'Forest', about: 'Wind and rustling leaves' },
            { id: 'fire', label: 'Fire', about: 'Crackling, while a campfire is on screen' },
            { id: 'graveyard', label: 'Graveyard', about: 'Owls and an eerie wind, while a graveyard at its biggest is on screen' },
        ],
    },
];

/** Each job's effect, the other way round: which job an effect is the sound of. */
const jobOf = Object.fromEntries(Object.entries(workEffect).map(([job, effect]) => [effect, job])) as
    Partial<Record<SoundEffectId, GoblinWorkClipId>>;

const brokenEffects = computed(() => [...brokenSounds].filter((id) => id !== 'music'));

onMounted(() => loadAudioSettings());

function percent(level: number): string {
    return `${Math.round(level * 100)}%`;
}

function silent(channel: AudioChannel): boolean {
    return volumeOf(channel) === 0;
}

function fileName(id: CustomSoundId): string {
    const file = audioSettings.customFiles[id] ?? '';
    return file.split('/').pop() || 'That file';
}

function folderLabel(id: CustomSoundId): string {
    return audioSettings.customFiles[id]
        ? `Playing ${fileName(id)}: choose another sound file`
        : 'Choose a sound file to play instead';
}

// The ambience playing for its play button, and how to stop it.
const previewing = ref<AmbienceId | null>(null);
let stopPreview: (() => void) | null = null;

function endPreview() {
    stopPreview?.();
    stopPreview = null;
    previewing.value = null;
}

onBeforeUnmount(endPreview);

async function play(effect: SoundEffectId) {
    const job = jobOf[effect];
    if (job) {
        await previewWork(job);
        return;
    }
    switch (effect) {
        case 'click':
            // The button's own click already plays one, unless it's off or has a file of its own.
            if (!audioSettings.effects.click.enabled || audioSettings.customFiles.click) {
                await previewEffect('click', click);
            }
            return;
        case 'goblin':
            await previewEffect('goblin', goblinEh(String(Math.random())));
            return;
        case 'levelUp':
            await previewEffect('levelUp', levelUp);
            return;
        case 'threadDone':
            await previewDoneSound();
            return;
    }
    if (!ambienceIds.includes(effect)) {
        return;
    }
    const ambience = effect as AmbienceId;
    const wasPlaying = previewing.value;
    endPreview();
    if (wasPlaying === ambience) {
        return;
    }
    previewing.value = ambience;
    stopPreview = previewAmbience(ambience, 8, () => {
        if (previewing.value === ambience) {
            previewing.value = null;
            stopPreview = null;
        }
    });
}

async function chooseFile(id: CustomSoundId) {
    const file = await window.overlordApp.chooseSoundFile();
    if (!file) {
        return;
    }
    audioSettings.customFiles[id] = file;
    await saveNow();
    await hear(id);
}

async function useBuiltIn(id: CustomSoundId) {
    delete audioSettings.customFiles[id];
    await saveNow();
    await hear(id);
}

/** Play what's now set, so the choice can be heard straight away. */
async function hear(id: CustomSoundId) {
    if (id === 'music') {
        await playMusic();
        return;
    }
    if (previewing.value === id) {
        endPreview();
    }
    // Wait for the file to be read, so it's the new sound that plays.
    await customBuffer(id);
    await play(id);
}

/**
 * The main process reads the chosen file, so it must have it before it's
 * asked for. (The save is sent before the read, and handled first.)
 */
async function saveNow() {
    await window.overlordApp.saveSettings({ audio: JSON.parse(JSON.stringify(audioSettings)) });
}
</script>

<style scoped>
.audio {
    display: flex;
    flex-direction: column;
    gap: 9px;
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

/* One line per slider: its name, the slider, its value, its speaker (and a play button). */
.mixer {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr) 3.2em auto auto auto;
    align-items: center;
    gap: 6px 12px;
}

.mixer.has-play {
    grid-template-columns: max-content minmax(0, 1fr) 3.2em auto auto auto auto;
}

.mixer-group {
    grid-column: 1 / -1;
    margin: 6px 0 0;
}

.mixer-name {
    font-size: 0.85em;
    color: var(--ink-soft);
}

.mixer-value {
    text-align: right;
    color: var(--ink);
}

.mixer input[type="range"] {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: none;
    background: transparent;
    box-shadow: none;
    accent-color: var(--wax);
}

.mixer .is-off {
    opacity: 0.5;
}

.play {
    min-width: 4.5em;
}

.options {
    display: flex;
    flex-direction: column;
    gap: 9px;
    margin-top: 6px;
}

.msg.error {
    color: #7d2a17;
}
</style>
