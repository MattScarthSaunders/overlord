/**
 * Pixel-art parchment scroll, drawn at low resolution onto a canvas that CSS
 * scales up with `image-rendering: pixelated`. Deterministic: the same size
 * always draws the same texture, so redraws on resize don't shimmer.
 */

/** Screen pixels per art pixel. */
export const scrollPixelScale = 3;
/** Height of each paper roll, in art pixels. */
export const rollRows = 11;
/** Horizontal space taken by the knobs and handles on each side, in art pixels. */
export const sideInset = 7;

export const scrollInk = '#3b2412';
export const parchment = '#ead7a4';

const palette = {
    outline: scrollInk,
    rollHighlight: '#fbf0cc',
    rollLight: '#efdcaa',
    rollBase: '#dcc283',
    rollShade: '#bd9f5f',
    rollDark: '#94733f',
    paper: parchment,
    paperSpeckDark: '#dbc38b',
    paperSpeckLight: '#f4e6bc',
    paperStain: '#d5ba7c',
    paperEdge: '#cdaf72',
    paperEdgeDark: '#ab8a50',
    rollShadow: '#c8ab70',
    woodLight: '#b0713f',
    woodBase: '#83502a',
    woodDark: '#57321b',
    knobHighlight: '#d39a5e',
};

// Rows of the rolled paper, top to bottom: a lit cylinder.
const rollBands = [
    palette.outline,
    palette.rollLight,
    palette.rollHighlight,
    palette.rollHighlight,
    palette.rollLight,
    palette.rollBase,
    palette.rollBase,
    palette.rollShade,
    palette.rollShade,
    palette.rollDark,
    palette.outline,
];

function hash(x: number, y: number, seed: number): number {
    let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
}

export function drawScroll(canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number) {
    const width = Math.max(40, Math.round(cssWidth / scrollPixelScale));
    const height = Math.max(40, Math.round(cssHeight / scrollPixelScale));
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width * scrollPixelScale}px`;
    canvas.style.height = `${height * scrollPixelScale}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);
    const px = (x: number, y: number, color: string, w = 1, h = 1) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    };

    drawPaper(px, width, height);
    drawRoll(px, width, 0);
    drawRoll(px, width, height - rollRows);
}

type Plot = (x: number, y: number, color: string, w?: number, h?: number) => void;

function drawPaper(px: Plot, width: number, height: number) {
    const top = rollRows - 2;
    const bottom = height - rollRows + 2;
    const left = sideInset + 1;
    const right = width - sideInset - 2;
    for (let y = top; y < bottom; y += 1) {
        // Torn edges: each side wanders in by 0–2 pixels, in short runs.
        const leftBite = Math.floor(hash(0, Math.floor(y / 3), 7) * 2.4);
        const rightBite = Math.floor(hash(1, Math.floor(y / 3), 7) * 2.4);
        const rowLeft = left + leftBite;
        const rowRight = right - rightBite;
        px(rowLeft, y, palette.outline);
        px(rowRight, y, palette.outline);
        for (let x = rowLeft + 1; x < rowRight; x += 1) {
            const fromEdge = Math.min(x - rowLeft, rowRight - x);
            let color = palette.paper;
            if (fromEdge <= 1) {
                color = palette.paperEdgeDark;
            } else if (fromEdge <= 3) {
                color = hash(x, y, 3) < 0.55 ? palette.paperEdge : palette.paper;
            } else {
                const noise = hash(x, y, 11);
                if (noise < 0.035) {
                    color = palette.paperSpeckDark;
                } else if (noise > 0.965) {
                    color = palette.paperSpeckLight;
                }
            }
            px(x, y, color);
        }
    }
    // A few faint age stains, kept away from the edges.
    const stains = Math.max(2, Math.round((right - left) * (bottom - top) / 9000));
    for (let index = 0; index < stains; index += 1) {
        const cx = left + 8 + Math.floor(hash(index, 1, 23) * (right - left - 16));
        const cy = top + 8 + Math.floor(hash(index, 2, 23) * (bottom - top - 16));
        const radius = 2 + Math.floor(hash(index, 3, 23) * 3);
        for (let dy = -radius; dy <= radius; dy += 1) {
            for (let dx = -radius - 1; dx <= radius + 1; dx += 1) {
                const inside = (dx * dx) / ((radius + 1) * (radius + 1)) + (dy * dy) / (radius * radius) <= 1;
                if (inside && hash(cx + dx, cy + dy, 29) < 0.6) {
                    px(cx + dx, cy + dy, palette.paperStain);
                }
            }
        }
    }
    // The top roll casts a short shadow onto the sheet.
    for (let x = left + 1; x < right; x += 1) {
        px(x, rollRows, palette.rollShadow);
        if (hash(x, rollRows + 1, 5) < 0.5) {
            px(x, rollRows + 1, palette.paperEdge);
        }
    }
}

function drawRoll(px: Plot, width: number, top: number) {
    // Rolled paper: a shaded cylinder between the handles.
    const rollLeft = sideInset - 1;
    const rollRight = width - sideInset;
    for (let row = 0; row < rollRows; row += 1) {
        px(rollLeft + 1, top + row, rollBands[row]!, rollRight - rollLeft - 2, 1);
    }
    // Rounded ends of the roll, with the paper's spiral showing.
    for (const [x, inward] of [[rollLeft, 1], [rollRight - 1, -1]] as const) {
        for (let row = 1; row < rollRows - 1; row += 1) {
            px(x, top + row, palette.outline);
        }
        px(x + inward, top + 3, palette.rollShade, 1, rollRows - 6);
        px(x + inward, top + 4, palette.rollDark, 1, 2);
    }
    // Wooden handle stubs and knobs at both ends.
    const handleTop = top + 3;
    const handleRows = rollRows - 6;
    for (const side of [0, 1]) {
        const handleX = side === 0 ? 2 : width - sideInset;
        const knobX = side === 0 ? 0 : width - 3;
        px(handleX, handleTop - 1, palette.outline, sideInset - 3, 1);
        px(handleX, handleTop, palette.woodLight, sideInset - 3, 1);
        px(handleX, handleTop + 1, palette.woodBase, sideInset - 3, handleRows - 2);
        px(handleX, handleTop + handleRows - 1, palette.woodDark, sideInset - 3, 1);
        px(handleX, handleTop + handleRows, palette.outline, sideInset - 3, 1);
        // Knob: a rounded block, lit from the top left.
        px(knobX, top + 1, palette.outline, 3, rollRows - 2);
        px(knobX + 1, top, palette.outline, 1, rollRows);
        px(knobX + 1, top + 2, palette.woodBase, 1, rollRows - 4);
        px(knobX + (side === 0 ? 1 : 1), top + 2, palette.knobHighlight, 1, 2);
        px(knobX + 1, top + rollRows - 4, palette.woodDark, 1, 2);
    }
}
