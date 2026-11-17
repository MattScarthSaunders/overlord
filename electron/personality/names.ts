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
] as const;

const nameEnds = [
    'bit',
    'wick',
    'spark',
    'loop',
    'finch',
    'gleam',
    'knot',
    'drift',
] as const;

function pick<T>(items: readonly T[], random: () => number): T {
    return items[Math.floor(random() * items.length)]!;
}

function makeRandom(seed: string): () => number {
    let state = 0;
    for (const char of seed) {
        state = (state * 31 + char.charCodeAt(0)) >>> 0;
    }
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

export function nameFromSeed(seed: string): string {
    const random = makeRandom(seed);
    return `${pick(nameStarts, random)}${pick(nameEnds, random)}`;
}
