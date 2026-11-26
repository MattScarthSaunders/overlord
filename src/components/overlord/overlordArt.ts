/**
 * Shared geometry for the overlord's pixel art (in art pixels), so the swing's
 * CSS ropes line up exactly with the ropes painted on the canvas.
 */
export const overlordArt = {
    width: 80,
    height: 76,
    /** Left edge (outline column) of each rope; a rope is 4 art pixels wide. */
    ropes: [16, 60] as const,
    ropeWidth: 4,
};

export const ropeColors = {
    outline: '#4a3218',
    light: '#d8b47a',
    dark: '#a9834c',
};
