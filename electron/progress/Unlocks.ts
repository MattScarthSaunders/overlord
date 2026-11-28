/**
 * What each level unlocks: the goblins' animations and the overlord's finery.
 * Shared by the main process (the overlord's level-up speeches) and the
 * renderer (what gets drawn). Each has to be claimed once its level is
 * reached (the gift box under the top-left banner). See docs/progress.md.
 *
 * From the start (level 0) the goblins can stand about, sit and kick rocks
 * about when idle, and think when working; the overlord wears his old brown tunic on a
 * bare swing seat. Animations that show a thread's state (waiting, asleep,
 * dead, done, walking about) are never locked.
 */

export type UnlockId =
    | 'whistle'
    | 'read'
    | 'write'
    | 'gum'
    | 'chop'
    | 'anvil'
    | 'weld'
    | 'sleepingBag'
    | 'cushion'
    | 'scarf'
    | 'cape'
    | 'crown';

export type Unlock = {
    id: UnlockId;
    level: number;
    /** Who it's for: the goblins, or the overlord himself. */
    for: 'goblins' | 'overlord';
    name: string;
    /** For the goblins, what it does; for the overlord, why he deserves it (his words). */
    about: string;
    /** What the overlord says when it's claimed. */
    said: string;
};

// Levels 2-10 in order of how advanced each one is.
export const unlocks: Unlock[] = [
    {
        id: 'whistle', level: 2, for: 'goblins', name: 'Whistling',
        about: 'Idle goblins whistle a little tune.',
        said: 'Now they\'ll be whistling that all day. Catchy, though.',
    },
    {
        id: 'read', level: 3, for: 'goblins', name: 'Reading',
        about: 'Working goblins sit down with a book.',
        said: 'Books! Some of them are even holding them the right way up.',
    },
    {
        id: 'write', level: 4, for: 'goblins', name: 'Writing',
        about: 'Working goblins scribble away with a quill.',
        said: 'Quills for everyone. Mind the ink, lads.',
    },
    {
        id: 'gum', level: 5, for: 'goblins', name: 'Bubble gum',
        about: 'Idle goblins chew gum and blow bubbles.',
        said: [
            'Bubble gum! We\'ve got bubble gum again! You\'ve no idea how relieved I am.',
            'Ever since we ran out, the boys have been getting irritable. Kicking rocks a bit too hard, if you know what I mean. Muttering. Looking at each other funny.',
            'Now they can chew in peace. Lovely stuff, boss.',
        ].join('\n\n'),
    },
    {
        id: 'chop', level: 6, for: 'goblins', name: 'Chopping wood',
        about: 'Working goblins chop logs for the fire.',
        said: 'An axe each. What could go wrong?',
    },
    {
        id: 'anvil', level: 7, for: 'goblins', name: 'The anvil',
        about: 'Working goblins hammer things into shape.',
        said: 'Hear that clanging? That\'s the sound of progress. Probably.',
    },
    {
        id: 'weld', level: 8, for: 'goblins', name: 'Welding',
        about: 'Working goblins weld things together. Sparks everywhere.',
        said: 'Masks on, lads! Don\'t look at the bright bit.',
    },
    {
        id: 'sleepingBag', level: 9, for: 'goblins', name: 'Sleeping bags',
        about: 'Sleeping goblins curl up in a warm bag.',
        said: 'Snug as bugs. Less snoring on cold nights, too.',
    },
    {
        id: 'cushion', level: 10, for: 'overlord', name: 'A cushion',
        about: 'This plank\'s been giving me splinters in places I won\'t mention. Sat on something plump, I can think properly, and a well-thought-through overlord is a better overlord.',
        said: 'Ooh. Oooh, that\'s lovely. Thank you, boss.',
    },
    {
        id: 'scarf', level: 25, for: 'overlord', name: 'A scarf',
        about: 'It gets draughty up on this swing. A warm overlord is a wise overlord, and you want me wise.',
        said: 'Toasty! And it\'s got stripes.',
    },
    {
        id: 'cape', level: 50, for: 'overlord', name: 'A cape',
        about: 'Every proper overlord has a cape. The lads stand up straighter when they see one billowing about.',
        said: 'Watch this. Swoosh! Magnificent.',
    },
    {
        id: 'crown', level: 75, for: 'overlord', name: 'A crown',
        about: 'So everyone knows who\'s in charge. It\'s mostly for them. Mostly.',
        said: 'It\'s a bit big. I\'ll grow into it.',
    },
];

const levelOf = Object.fromEntries(unlocks.map((unlock) => [unlock.id, unlock.level])) as Record<UnlockId, number>;

export function levelFor(id: UnlockId): number {
    return levelOf[id];
}

/** Reached, and claimed: it's in use. */
export function isUnlocked(id: UnlockId, level: number, claimed: readonly string[]): boolean {
    return level >= levelOf[id] && claimed.includes(id);
}

/** Reached but not yet claimed. */
export function readyToClaim(level: number, claimed: readonly string[]): Unlock[] {
    return unlocks.filter((unlock) => level >= unlock.level && !claimed.includes(unlock.id));
}

/** The goblin animations that are unlocked, and by what (the rest are always there). */
export const goblinClipUnlocks: Partial<Record<string, UnlockId>> = {
    whistle: 'whistle',
    read: 'read',
    write: 'write',
    gum: 'gum',
    chop: 'chop',
    anvil: 'anvil',
    weld: 'weld',
};

/** The unlocks reached going from one level to another. */
export function unlocksBetween(from: number, to: number): Unlock[] {
    return unlocks.filter((unlock) => unlock.level > from && unlock.level <= to);
}

/** Levels where the overlord comes down to say something. */
export const levelSpeeches: Partial<Record<number, string>> = {
    1: [
        'Oi! Did you see that? One of the lads only went and finished something. Start to end, done, proper job.',
        'That\'s your first task complete, boss, and that makes you **level 1**. Congratulations!',
        'Keep them busy and the camp gets better for it: new tricks for the lads, and maybe one or two nice things for me. When there\'s something to be had, a gift box turns up under the banner, top left. Open it and claim what you\'ve earned.',
    ].join('\n\n'),
};

/** What the overlord has to say going from one level to another, if anything. */
export function speechBetween(from: number, to: number): string | null {
    const said: string[] = [];
    for (let level = from + 1; level <= to; level += 1) {
        const speech = levelSpeeches[level];
        if (speech) {
            said.push(speech);
        }
    }
    return said.length ? said.join('\n\n') : null;
}
