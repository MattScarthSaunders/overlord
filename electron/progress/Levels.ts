/**
 * The level curve: how much XP each of the 100 levels takes.
 *
 * 1 XP is a tenth of a cent of tokens at list API prices (see Pricing.ts), so
 * 1,000 XP is $1 of tokens. A heavy day of agent work is roughly $50-80 of
 * tokens: about 60,000 XP.
 *
 * Level 1 is free: it's given the first time a thread finishes a task. From
 * there, each level costs more than the last, and how fast that cost grows
 * changes by band:
 *
 *   2-10    quick: 500 XP, growing 25% a level, to 3,000
 *   11-25   harder: growing 11% a level, to 15,000
 *   26-75   steady: 700 XP more each level, to 50,000
 *   76-100  a day's work each: 60,000, growing 3% a level, to 120,000
 */

export const maxLevel = 100;

/** About a heavy day's agent work, in XP: the cost of level 76. */
export const dayOfWorkXp = 60_000;

type Band = { to: number; cost: (level: number) => number };

const bands: Band[] = [
    // 2..10: 500 → 3,000, geometric.
    { to: 10, cost: (level) => 500 * Math.pow(3_000 / 500, (level - 2) / 8) },
    // 11..25: → 15,000, geometric (gentler than the first band, from a higher base).
    { to: 25, cost: (level) => 3_000 * Math.pow(15_000 / 3_000, (level - 10) / 15) },
    // 26..75: linear, +700 a level.
    { to: 75, cost: (level) => 15_000 + (level - 25) * 700 },
    // 76..100: a day's work, rising to two days'.
    { to: 100, cost: (level) => dayOfWorkXp * Math.pow(2, (level - 76) / 24) },
];

/** Rounded to a tidy number: 2 significant figures under 10,000, else the nearest 500. */
function tidy(xp: number): number {
    if (xp < 10_000) {
        const step = Math.pow(10, Math.floor(Math.log10(xp)) - 1);
        return Math.round(xp / step) * step;
    }
    return Math.round(xp / 500) * 500;
}

/** XP to go from `level - 1` to `level` (level 2..100). Level 1 costs nothing. */
export function levelCost(level: number): number {
    if (level <= 1) {
        return 0;
    }
    const band = bands.find((candidate) => level <= candidate.to) ?? bands[bands.length - 1]!;
    return tidy(band.cost(level));
}

/** Total XP needed to reach each level, index = level (0 and 1 are 0). */
export const levelTotals: number[] = (() => {
    const totals = [0, 0];
    for (let level = 2; level <= maxLevel; level += 1) {
        totals.push(totals[level - 1]! + levelCost(level));
    }
    return totals;
})();

export type LevelProgress = {
    level: number;
    /** XP earned since reaching this level. */
    intoLevel: number;
    /** XP this level takes to finish (0 at the top level). */
    levelSize: number;
};

/**
 * Where `xp` puts you. Before the first finished task you're level 0,
 * however much XP has built up; it all counts once level 1 is reached.
 */
export function progressFor(xp: number, unlocked: boolean): LevelProgress {
    if (!unlocked) {
        return { level: 0, intoLevel: 0, levelSize: 0 };
    }
    let level = 1;
    while (level < maxLevel && xp >= levelTotals[level + 1]!) {
        level += 1;
    }
    if (level === maxLevel) {
        return { level, intoLevel: 0, levelSize: 0 };
    }
    return { level, intoLevel: xp - levelTotals[level]!, levelSize: levelCost(level + 1) };
}
