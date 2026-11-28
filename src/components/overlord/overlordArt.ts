/**
 * Shared geometry for the overlord's pixel art (in art pixels), so the swing's
 * CSS ropes line up exactly with the ropes painted on the canvas.
 */
export const overlordArt = {
    width: 80,
    /** Tall enough for his cloak, which hangs well below the seat. */
    height: 90,
    /** Left edge (outline column) of each rope; a rope is 4 art pixels wide. */
    ropes: [16, 60] as const,
    ropeWidth: 4,
};

/** The peeking overlord (scale 2) is this far up when hidden: art plus shadow. */
export const summonerHiddenAt = `translateY(-${overlordArt.height * 2 + 24}px)`;

/** Shared between a swing and its rider: the swing's current angle in degrees. */
export type SwayState = { angle: number };
export const swayKey = Symbol('overlordSway');

export const ropeColors = {
    outline: '#4a3218',
    light: '#d8b47a',
    dark: '#a9834c',
};

/** His golden ropes (a level 60 reward): gold thread twisted the same way. */
export const goldRopeColors = {
    outline: '#5a3a10',
    light: '#f2cf6b',
    dark: '#c48f2e',
};

/** What the overlord can be dressed in (electron/progress/Unlocks.ts). */
export const overlordItems = ['cushion', 'scarf', 'cape', 'crown', 'pet', 'ropes', 'sceptre'] as const;
export type OverlordItem = typeof overlordItems[number];
export type OverlordDress = Partial<Record<OverlordItem, boolean>>;

/** The statue (level 100) is carved in all his finery; no bat, it's a statue. */
export const statueDress: OverlordDress = Object.fromEntries(
    overlordItems.map((item) => [item, item !== 'pet']),
);
