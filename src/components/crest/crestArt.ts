/**
 * Each provider's mark, as SVG, for the pixel-art pieces that carry it: the
 * usage orbs' shields and a band's banner. Drawn small onto a canvas and
 * snapped to hard pixels by whoever shows it.
 */

export type Crest = 'claude' | 'cursor';

/** The cloth or field a mark sits on. */
export const crestField: Record<Crest, string> = {
    claude: '#efe4cf',
    cursor: '#1d1d22',
};

/** The colours each mark is drawn in. */
export const crestInk: Record<Crest, string[]> = {
    claude: ['#d97757'],
    cursor: ['#f2f2f2', '#a9a9ad', '#5c5c63'],
};

/** Gold trim round a shield or banner. */
export const crestTrim = '#c9a24a';

/** The darkest outline, as on the rest of the art. */
export const crestOutline = '#16110b';

/**
 * The mark, centred on (x, y). At scale 1 it's about 22 units across, which
 * fits the shield's 34×40 artwork.
 */
export function crestMark(crest: Crest, x: number, y: number, scale = 1): string {
    if (crest === 'claude') {
        // Claude's spark: rays of uneven length round a point.
        const rays = Array.from({ length: 8 }, (_, index) => {
            const angle = ((index * 45 + 10) * Math.PI) / 180;
            const length = [11, 8, 10.5, 8.5][index % 4]!;
            return `<line x1="0" y1="0" x2="${(Math.cos(angle) * length).toFixed(2)}" y2="${(Math.sin(angle) * length).toFixed(2)}"/>`;
        }).join('');
        return `<g transform="translate(${x} ${y}) scale(${scale})" stroke="${crestInk.claude[0]}" stroke-width="2.4" stroke-linecap="square">${rays}</g>`;
    }
    // Cursor's cube.
    return `<g transform="translate(${x} ${y + 0.5 * scale}) scale(${1.1 * scale})">`
        + `<polygon points="0,-10 8.7,-5 0,0 -8.7,-5" fill="${crestInk.cursor[0]}"/>`
        + `<polygon points="-8.7,-5 0,0 0,10 -8.7,5" fill="${crestInk.cursor[1]}"/>`
        + `<polygon points="8.7,-5 8.7,5 0,10 0,0" fill="${crestInk.cursor[2]}"/>`
        + '</g>';
}

/**
 * Draw SVG artwork onto a canvas as pixel art: rendered at the canvas's own
 * size, then every pixel either fully there or not (no soft edges).
 */
export function drawPixelArt(
    canvas: HTMLCanvasElement,
    svg: string,
    draw: (ctx: CanvasRenderingContext2D, image: HTMLImageElement) => void,
    done?: () => void,
) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return;
    }
    const image = new Image();
    image.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        draw(ctx, image);
        ctx.restore();
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = pixels.data;
        for (let i = 3; i < data.length; i += 4) {
            data[i] = data[i]! >= 110 ? 255 : 0;
        }
        ctx.putImageData(pixels, 0, 0);
        done?.();
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * SVG artwork rendered to an offscreen canvas of the given size as pixel art
 * (hard edges, as drawPixelArt), for drawing from in pieces. Given a palette,
 * every pixel is also snapped to its nearest colour, so no blended in-between
 * shades are left where shapes meet.
 */
export function renderPixelArt(
    svg: string,
    width: number,
    height: number,
    palette: string[] = [],
): Promise<HTMLCanvasElement> {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const colours = palette.map(hexToRgb);
    return new Promise((resolve) => {
        drawPixelArt(canvas, svg, (ctx, image) => {
            ctx.drawImage(image, 0, 0, width, height);
        }, () => {
            const ctx = canvas.getContext('2d');
            if (ctx && colours.length) {
                const pixels = ctx.getImageData(0, 0, width, height);
                snapToPalette(pixels.data, colours);
                ctx.putImageData(pixels, 0, 0);
            }
            resolve(canvas);
        });
    });
}

function hexToRgb(hex: string): [number, number, number] {
    const value = Number.parseInt(hex.replace('#', ''), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function snapToPalette(data: Uint8ClampedArray, colours: Array<[number, number, number]>) {
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) {
            continue;
        }
        let best = colours[0]!;
        let bestDistance = Infinity;
        for (const colour of colours) {
            const distance = (data[i]! - colour[0]) ** 2 + (data[i + 1]! - colour[1]) ** 2 + (data[i + 2]! - colour[2]) ** 2;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = colour;
            }
        }
        data[i] = best[0];
        data[i + 1] = best[1];
        data[i + 2] = best[2];
    }
}
