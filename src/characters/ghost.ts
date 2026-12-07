/**
 * A goblin's ghost: drawn when a dead thread is buried, rising out of its
 * grave and up into the sky. Pale blue-white and see-through, goblin ears and
 * short arms, and a wispy tail where its legs were that wiggles as it goes
 * (one canvas per frame of the wiggle).
 */

// The ghost from the tail up: W body, S shade (its right side), E eyes, M
// mouth, '.' clear. The outline is added round whatever's drawn.
const body = [
    '.......WWWWW.......',
    'WW...WWWWWWWWS...SS',
    '.WWWWWWWWWWWWWSSSS.',
    '..WWWWWWWWWWWWWSS..',
    '....WWWWWWWWWWS....',
    '....WWEEWWWEEWS....',
    '....WWEEWWWEEWS....',
    '....WWWWWWWWWWS....',
    '....WWWWWMWWWWS....',
    '.....WWWWWWWWS.....',
    '......WWWWWWS......',
    '.....WWWWWWWWS.....',
    '..WWWWWWWWWWWWSS...',
    '..W..WWWWWWWWS..S..',
    '.....WWWWWWWWS.....',
];

const colors: Record<string, string> = {
    W: '#f4f9ff',
    S: '#cfe0f4',
    E: '#4a5d80',
    M: '#4a5d80',
    O: '#9bb6d9',
};

/** Rows of tail below the body, tapering to a point. */
const tailRows = 10;
/** Clear art pixels round the ghost, so the tail has room to swing. */
const pad = 3;
export const ghostFrameCount = 4;

let frames: HTMLCanvasElement[] | null = null;

/** The ghost's frames, drawn once: its tail a quarter-wiggle further on in each. */
export function ghostFrames(): HTMLCanvasElement[] {
    frames ??= Array.from({ length: ghostFrameCount }, (_, index) => drawFrame((index * 2 * Math.PI) / ghostFrameCount));
    return frames;
}

function drawFrame(phase: number): HTMLCanvasElement {
    const width = body[0]!.length + pad * 2;
    const height = body.length + tailRows + 2;
    const grid: Array<Array<string | null>> = Array.from({ length: height }, () => Array(width).fill(null));
    body.forEach((row, y) => {
        [...row].forEach((cell, x) => {
            if (cell !== '.') {
                grid[y + 1]![x + pad] = cell;
            }
        });
    });
    // The tail: narrowing to a point, swinging further the nearer the tip,
    // each row overlapping the one above so it never comes apart.
    const middle = pad + body[0]!.length / 2;
    let previous = { left: pad + 5, right: pad + 14 };
    for (let row = 0; row < tailRows; row += 1) {
        const t = (row + 1) / tailRows;
        const half = 4.5 * (1 - t) ** 0.9;
        const swing = 2.6 * t ** 1.3 * Math.sin(row * 0.75 - phase);
        let left = Math.round(middle + swing - half);
        let right = Math.max(left + 1, Math.round(middle + swing + half));
        if (left >= previous.right) {
            left = previous.right - 1;
            right = Math.max(right, left + 1);
        }
        if (right <= previous.left) {
            right = previous.left + 1;
            left = Math.min(left, right - 1);
        }
        for (let x = left; x < right; x += 1) {
            grid[body.length + 1 + row]![x] = x === right - 1 && right - left > 2 ? 'S' : 'W';
        }
        previous = { left, right };
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            let cell = grid[y]![x];
            if (!cell) {
                const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid[y + dy!]?.[x + dx!]);
                if (!near) {
                    continue;
                }
                cell = 'O';
            }
            ctx.fillStyle = colors[cell]!;
            ctx.fillRect(x, y, 1, 1);
        }
    }
    return canvas;
}
