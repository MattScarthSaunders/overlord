import { randomBytes } from 'node:crypto';
import type { Personality } from '../Api.js';
import { demeanorTraits, moodTraits, quirkTraits } from './traits.js';

const nameStarts = [
    'Pip',
    'Moth',
    'Nori',
    'Bean',
    'Lumen',
    'Quill',
    'Moss',
    'Pebble',
    'Vesper',
    'Cobalt',
];

const nameEnds = [
    'bit',
    'wick',
    'spark',
    'loop',
    'finch',
    'gleam',
    'knot',
    'drift',
];

function pick<T>(items: readonly T[], random: () => number): T {
    return items[Math.floor(random() * items.length)]!;
}

function makeRandom(seed?: string): () => number {
    if (!seed) {
        return Math.random;
    }
    let state = 0;
    for (const char of seed) {
        state = (state * 31 + char.charCodeAt(0)) >>> 0;
    }
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

export function generatePersonality(seed?: string): Personality {
    const random = makeRandom(seed ?? randomBytes(8).toString('hex'));
    const mood = pick(moodTraits, random);
    const demeanor = pick(demeanorTraits, random);
    const quirk = pick(quirkTraits, random);
    const name = `${pick(nameStarts, random)}${pick(nameEnds, random)}`;
    const faceVariant = Math.floor(random() * 3);
    const blurb = `${name} is a ${mood}, ${demeanor} companion who ${quirk}.`;
    return {
        id: seed ?? randomBytes(8).toString('hex'),
        name,
        traits: [mood, demeanor, quirk],
        blurb,
        faceVariant,
    };
}
