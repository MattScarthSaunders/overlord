/**
 * Pixel-art parchment scroll, drawn at low resolution onto a canvas that CSS
 * scales up with `image-rendering: pixelated`.
 *
 * The scroll can be "wound": render(offset) slides the parchment by `offset`
 * art pixels and turns both paper rolls by the matching angle, so scrolling
 * the terminal looks like the rolls are winding the sheet. Everything is
 * deterministic, so the same size and offset always draw the same picture.
 */

/** Screen pixels per art pixel. */
export const scrollPixelScale = 3;
/** Height of each paper roll, in art pixels. */
export const rollRows = 11;
/** Horizontal space taken by the knobs and handles on each side, in art pixels. */
export const sideInset = 7;

export const scrollInk = '#3b2412';
export const parchment = '#ead7a4';

// Paper texture repeats every this many art rows (tall enough not to notice).
const tileRows = 384;
// Radius of the rolls, in art pixels: paper travel / radius = turn angle.
const rollRadius = 4.5;
const rollCenter = (rollRows - 1) / 2;

const hex = {
    outline: scrollInk,
    rollHighlight: '#fbf0cc',
    rollLight: '#efdcaa',
    rollBase: '#dcc283',
    rollShade: '#bd9f5f',
    rollDark: '#94733f',
    rollDeep: '#6f532b',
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

type Palette = { [K in keyof typeof hex]: number };

/** '#rrggbb' → packed pixel for a little-endian Uint32Array over ImageData. */
function pack(color: string): number {
    const value = Number.parseInt(color.slice(1), 16);
    const r = (value >> 16) & 0xff;
    const g = (value >> 8) & 0xff;
    const b = value & 0xff;
    return ((0xff << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

const color = Object.fromEntries(
    Object.entries(hex).map(([key, value]) => [key, pack(value)]),
) as Palette;

// Rows of each roll, top to bottom: a cylinder lit from above. The lighting
// stays put while the roll turns; only the surface details move.
const rollBands = [
    color.outline,
    color.rollLight,
    color.rollHighlight,
    color.rollHighlight,
    color.rollLight,
    color.rollBase,
    color.rollBase,
    color.rollShade,
    color.rollShade,
    color.rollDark,
    color.outline,
];
// The colour a surface mark takes on each band: one step darker.
const rollMarks = [
    color.outline,
    color.rollBase,
    color.rollLight,
    color.rollLight,
    color.rollBase,
    color.rollShade,
    color.rollShade,
    color.rollDark,
    color.rollDark,
    color.rollDeep,
    color.outline,
];

function hash(x: number, y: number, seed: number): number {
    let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
}

function mod(value: number, size: number): number {
    return ((value % size) + size) % size;
}

type RollSpeck = { x: number; angle: number };

export class ScrollArt {

    private width = 0;
    private height = 0;
    private ctx: CanvasRenderingContext2D | null;
    private image: ImageData | null = null;
    private pixels = new Uint32Array(0);
    // One full-width strip of parchment, `tileRows` tall, wrapping vertically.
    private tile = new Uint32Array(0);
    private specks: RollSpeck[] = [];
    private lastOffset = 0;
    private lastRollOffset = 0;
    // How far unrolled: 0 is the two rolls together, 1 the whole sheet.
    private open = 1;

    constructor(private readonly canvas: HTMLCanvasElement) {
        this.ctx = canvas.getContext('2d');
    }

    /** Fit the art to a new CSS size and redraw at the current offset. */
    resize(cssWidth: number, cssHeight: number) {
        const width = Math.max(40, Math.round(cssWidth / scrollPixelScale));
        const height = Math.max(rollRows * 2, Math.round(cssHeight / scrollPixelScale));
        if (width !== this.width || height !== this.height) {
            this.width = width;
            this.height = height;
            this.canvas.width = width;
            this.canvas.height = height;
            this.canvas.style.width = `${width * scrollPixelScale}px`;
            this.canvas.style.height = `${height * scrollPixelScale}px`;
            this.image = this.ctx?.createImageData(width, height) ?? null;
            this.pixels = this.image ? new Uint32Array(this.image.data.buffer) : new Uint32Array(0);
            this.buildTile();
            this.buildSpecks();
        }
        this.render(this.lastOffset, this.lastRollOffset);
    }

    /**
     * Draw with the parchment moved up by `offset` art pixels (snapped to whole
     * pixels) and the rolls turned to match `rollOffset`, which can trail the
     * paper so the rolls wind smoothly while the paper stays with the text.
     */
    render(offset: number, rollOffset = offset) {
        this.lastOffset = offset;
        this.lastRollOffset = rollOffset;
        if (!this.ctx || !this.image) {
            return;
        }
        this.pixels.fill(0);
        const shown = this.shownRows();
        this.drawPaper(Math.round(offset), shown);
        // Paper feeding upward turns the front of both rolls upward; unrolling,
        // the bottom roll turns as the paper comes off it.
        const angle = -rollOffset / rollRadius;
        this.drawRoll(0, angle);
        this.drawRoll(shown - rollRows, angle + Math.PI / 3 + (shown - this.height) / rollRadius);
        this.ctx.putImageData(this.image, 0, 0);
    }

    /**
     * Unroll the sheet to `fraction` (0: the two rolls together, 1: open) and
     * redraw. Returns how far down the bottom roll's lower edge is, in CSS px.
     */
    setOpen(fraction: number): number {
        this.open = Math.min(1, Math.max(0, fraction));
        this.render(this.lastOffset, this.lastRollOffset);
        return this.shownRows() * scrollPixelScale;
    }

    /** Rows from the top of the top roll to the bottom of the bottom one. */
    private shownRows(): number {
        const closed = rollRows * 2 - 2;
        return Math.round(closed + (this.height - closed) * this.open);
    }

    private paperBounds() {
        return {
            top: rollRows - 2,
            bottom: this.height - rollRows + 2,
            left: sideInset + 1,
            right: this.width - sideInset - 2,
        };
    }

    private buildTile() {
        const { left, right } = this.paperBounds();
        const width = this.width;
        const tile = new Uint32Array(width * tileRows);
        for (let y = 0; y < tileRows; y += 1) {
            // Torn edges: each side wanders in by 0–2 pixels, in short runs.
            const leftBite = Math.floor(hash(0, Math.floor(y / 3), 7) * 2.4);
            const rightBite = Math.floor(hash(1, Math.floor(y / 3), 7) * 2.4);
            const rowLeft = left + leftBite;
            const rowRight = right - rightBite;
            const row = y * width;
            tile[row + rowLeft] = color.outline;
            tile[row + rowRight] = color.outline;
            for (let x = rowLeft + 1; x < rowRight; x += 1) {
                const fromEdge = Math.min(x - rowLeft, rowRight - x);
                let pixel = color.paper;
                if (fromEdge <= 1) {
                    pixel = color.paperEdgeDark;
                } else if (fromEdge <= 3) {
                    pixel = hash(x, y, 3) < 0.55 ? color.paperEdge : color.paper;
                } else {
                    const noise = hash(x, y, 11);
                    if (noise < 0.035) {
                        pixel = color.paperSpeckDark;
                    } else if (noise > 0.965) {
                        pixel = color.paperSpeckLight;
                    }
                }
                tile[row + x] = pixel;
            }
        }
        // Faint age stains, kept off the edges; they wrap with the tile.
        const span = right - left;
        const stains = Math.max(3, Math.round((span * tileRows) / 9000));
        for (let index = 0; index < stains; index += 1) {
            const cx = left + 8 + Math.floor(hash(index, 1, 23) * (span - 16));
            const cy = Math.floor(hash(index, 2, 23) * tileRows);
            const radius = 2 + Math.floor(hash(index, 3, 23) * 3);
            for (let dy = -radius; dy <= radius; dy += 1) {
                for (let dx = -radius - 1; dx <= radius + 1; dx += 1) {
                    const inside = (dx * dx) / ((radius + 1) * (radius + 1))
                        + (dy * dy) / (radius * radius) <= 1;
                    if (inside && hash(cx + dx, cy + dy, 29) < 0.6) {
                        tile[mod(cy + dy, tileRows) * width + cx + dx] = color.paperStain;
                    }
                }
            }
        }
        this.tile = tile;
    }

    private buildSpecks() {
        // Fibres on the rolled paper: a scattering of marks around the cylinder.
        const specks: RollSpeck[] = [];
        for (let x = sideInset + 1; x < this.width - sideInset - 1; x += 1) {
            if (hash(x, 0, 41) < 0.22) {
                specks.push({ x, angle: hash(x, 1, 41) * Math.PI * 2 });
            }
        }
        this.specks = specks;
    }

    private drawPaper(offset: number, shown = this.height) {
        const { top, left, right } = this.paperBounds();
        const bottom = Math.min(this.paperBounds().bottom, shown - rollRows + 2);
        const width = this.width;
        for (let y = top; y < bottom; y += 1) {
            const source = mod(y + offset, tileRows) * width;
            this.pixels.set(this.tile.subarray(source + left, source + right + 1), y * width + left);
        }
        // The top roll casts a short shadow onto the sheet (it doesn't move).
        for (let x = left + 3; x < right - 2; x += 1) {
            this.plot(x, rollRows, color.rollShadow);
            if (hash(x, rollRows + 1, 5) < 0.5) {
                this.plot(x, rollRows + 1, color.paperEdge);
            }
        }
    }

    /** Row on a cylinder of `radius` for a surface point at `angle`, or null if it faces away. */
    private rowFor(top: number, angle: number, radius: number): number | null {
        if (Math.cos(angle) < 0.2) {
            return null;
        }
        return top + Math.round(rollCenter + radius * Math.sin(angle));
    }

    private drawRoll(top: number, angle: number) {
        const width = this.width;
        const rollLeft = sideInset - 1;
        const rollRight = width - sideInset;
        for (let row = 0; row < rollRows; row += 1) {
            this.fill(rollLeft + 1, top + row, rollRight - rollLeft - 2, 1, rollBands[row]!);
        }
        // Surface details, carried round as the roll turns. They bunch up near
        // the top and bottom of the cylinder and sweep across its face.
        const mark = (x: number, y: number) => {
            this.plot(x, y, rollMarks[y - top]!);
        };
        // The edge of the outermost layer: a seam right across the roll.
        const seam = this.rowFor(top, angle, rollRadius);
        if (seam !== null && seam > top && seam < top + rollRows - 1) {
            for (let x = rollLeft + 2; x < rollRight - 2; x += 1) {
                mark(x, seam);
            }
        }
        // Two fainter dashed layer lines a third of a turn apart.
        for (const shift of [(Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
            const row = this.rowFor(top, angle + shift, rollRadius);
            if (row === null || row <= top || row >= top + rollRows - 1) {
                continue;
            }
            for (let x = rollLeft + 2; x < rollRight - 2; x += 1) {
                if (hash(x >> 1, Math.round(shift * 10), 17) < 0.45) {
                    mark(x, row);
                }
            }
        }
        for (const speck of this.specks) {
            const row = this.rowFor(top, angle + speck.angle, rollRadius);
            if (row !== null && row > top && row < top + rollRows - 1) {
                mark(speck.x, row);
            }
        }
        // Rounded ends of the roll, with the paper's spiral showing.
        for (const [x, inward] of [[rollLeft, 1], [rollRight - 1, -1]] as const) {
            this.fill(x, top + 1, 1, rollRows - 2, color.outline);
            this.fill(x + inward, top + 3, 1, rollRows - 6, color.rollShade);
            this.fill(x + inward, top + 4, 1, 2, color.rollDark);
        }
        // Wooden handle stubs and knobs at both ends; notches show them turn.
        const handleTop = top + 3;
        const handleRows = rollRows - 6;
        for (const side of [0, 1]) {
            const handleX = side === 0 ? 2 : width - sideInset;
            const knobX = side === 0 ? 0 : width - 3;
            const handleWidth = sideInset - 3;
            this.fill(handleX, handleTop - 1, handleWidth, 1, color.outline);
            this.fill(handleX, handleTop, handleWidth, 1, color.woodLight);
            this.fill(handleX, handleTop + 1, handleWidth, handleRows - 2, color.woodBase);
            this.fill(handleX, handleTop + handleRows - 1, handleWidth, 1, color.woodDark);
            this.fill(handleX, handleTop + handleRows, handleWidth, 1, color.outline);
            for (const shift of [0, Math.PI]) {
                const row = this.rowFor(top, angle + shift + 0.6, 2);
                if (row !== null) {
                    this.fill(handleX + 1, row, handleWidth - 2, 1, color.woodDark);
                }
            }
            // Knob: a rounded block lit from the top, with a turning groove.
            this.fill(knobX, top + 1, 3, rollRows - 2, color.outline);
            this.fill(knobX + 1, top, 1, rollRows, color.outline);
            this.fill(knobX + 1, top + 2, 1, rollRows - 4, color.woodBase);
            this.fill(knobX + 1, top + 2, 1, 2, color.knobHighlight);
            this.fill(knobX + 1, top + rollRows - 4, 1, 2, color.woodDark);
            const groove = this.rowFor(top, angle + 1.2, 3.5);
            if (groove !== null && groove >= top + 2 && groove <= top + rollRows - 3) {
                this.plot(knobX + 1, groove, color.outline);
            }
        }
    }

    private plot(x: number, y: number, pixel: number) {
        if (x >= 0 && x < this.width && y >= 0 && y < this.height) {
            this.pixels[y * this.width + x] = pixel;
        }
    }

    private fill(x: number, y: number, w: number, h: number, pixel: number) {
        for (let row = Math.max(0, y); row < Math.min(this.height, y + h); row += 1) {
            const start = row * this.width;
            this.pixels.fill(pixel, start + Math.max(0, x), start + Math.min(this.width, x + w));
        }
    }

}

/**
 * Keeps the parchment exactly where the text is, and eases the rolls' turn
 * towards it so they wind smoothly.
 * Big jumps are clamped so a long jump spins at most a couple of turns.
 */
export class ScrollWinder {

    private current = 0;
    private target = 0;
    private frame: number | null = null;
    private lastTime = 0;
    // Furthest the animation trails the target, in art pixels (≈ 2 turns).
    private readonly maxLag = rollRadius * Math.PI * 4;

    constructor(private readonly art: ScrollArt) {}

    /** Jump straight to `offset` with no winding. */
    snap(offset: number) {
        this.stop();
        this.current = offset;
        this.target = offset;
        this.art.render(offset);
    }

    /** Move the paper to `offset` now and wind the rolls after it. */
    windTo(offset: number) {
        this.target = offset;
        const lag = this.target - this.current;
        if (Math.abs(lag) > this.maxLag) {
            this.current = this.target - Math.sign(lag) * this.maxLag;
        }
        // Draw the paper in the same frame the text moves in.
        this.art.render(this.target, this.current);
        if (this.frame === null) {
            this.lastTime = performance.now();
            this.frame = requestAnimationFrame(this.tick);
        }
    }

    stop() {
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
    }

    private readonly tick = (now: number) => {
        const dt = Math.min(0.05, (now - this.lastTime) / 1000);
        this.lastTime = now;
        // Exponential ease: covers ~90% of the distance in ~0.15s.
        this.current += (this.target - this.current) * (1 - Math.exp(-dt * 15));
        if (Math.abs(this.target - this.current) < 0.02) {
            this.current = this.target;
        }
        this.art.render(this.target, this.current);
        this.frame = this.current === this.target ? null : requestAnimationFrame(this.tick);
    };

}
