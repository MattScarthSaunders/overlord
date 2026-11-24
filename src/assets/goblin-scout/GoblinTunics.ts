import { goblinSheet } from './GoblinSheet.js';

const tunicSource = {
    r: 132,
    g: 136,
    b: 142,
} as const;

const zzzWhite = {
    r: 235,
    g: 237,
    b: 233,
} as const;

export const tunicPalettes = {
    grey: {
        r: 132,
        g: 136,
        b: 142,
    },
    black: {
        r: 28,
        g: 28,
        b: 32,
    },
    ochre: {
        r: 148,
        g: 108,
        b: 32,
    },
    oxblood: {
        r: 96,
        g: 24,
        b: 32,
    },
    navy: {
        r: 32,
        g: 48,
        b: 92,
    },
} as const;

export type GoblinTunic = keyof typeof tunicPalettes;

const tunicIds = Object.keys(tunicPalettes) as GoblinTunic[];

let tintedUrls: Promise<Record<GoblinTunic, string>> | null = null;

export function pickGoblinTunic(seed: string): GoblinTunic {
    let hash = 0;
    for (let index = 0; index < seed.length; index += 1) {
        hash = (hash * 31 + seed.charCodeAt(index)) | 0;
    }
    return tunicIds[Math.abs(hash) % tunicIds.length];
}

// Roughly this share of goblins wear the purple floppy hat.
const HAT_CHANCE = 0.4;

export function pickGoblinHat(seed: string): boolean {
    let hash = 7;
    for (let index = 0; index < seed.length; index += 1) {
        hash = (hash * 131 + seed.charCodeAt(index)) | 0;
    }
    return (Math.abs(hash) % 1000) / 1000 < HAT_CHANCE;
}

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to load goblin sheet'));
        image.src = url;
    });
}

function isTunicPixel(pixels: Uint8ClampedArray, index: number) {
    return (
        pixels[index] === tunicSource.r &&
        pixels[index + 1] === tunicSource.g &&
        pixels[index + 2] === tunicSource.b &&
        pixels[index + 3] === 255
    );
}

function pixelIndex(x: number, y: number, width: number) {
    return (y * width + x) * 4;
}

function whitenSleepMarks(pixels: Uint8ClampedArray, width: number, height: number) {
    const frameSize = goblinSheet.frameSize;
    const columns = Math.floor(width / frameSize);
    const rows = Math.floor(height / frameSize);
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            whitenTileMarks(
                pixels,
                width,
                column * frameSize,
                row * frameSize,
                frameSize,
            );
        }
    }
}

function whitenTileMarks(
    pixels: Uint8ClampedArray,
    width: number,
    originX: number,
    originY: number,
    frameSize: number,
) {
    const pending = new Set<number>();
    for (let localY = 0; localY < frameSize; localY += 1) {
        for (let localX = 0; localX < frameSize; localX += 1) {
            const x = originX + localX;
            const y = originY + localY;
            const index = pixelIndex(x, y, width);
            if (isTunicPixel(pixels, index)) {
                pending.add(localY * frameSize + localX);
            }
        }
    }
    if (pending.size === 0) {
        return;
    }
    const components: Array<{
        cells: number[];
        maxY: number;
    }> = [];
    while (pending.size > 0) {
        const start = pending.values().next().value as number;
        pending.delete(start);
        const stack = [start];
        const cells = [start];
        let maxY = Math.floor(start / frameSize);
        while (stack.length > 0) {
            const cell = stack.pop() as number;
            const localX = cell % frameSize;
            const localY = Math.floor(cell / frameSize);
            for (let dy = -1; dy <= 1; dy += 1) {
                for (let dx = -1; dx <= 1; dx += 1) {
                    if (dx === 0 && dy === 0) {
                        continue;
                    }
                    const nextX = localX + dx;
                    const nextY = localY + dy;
                    if (nextX < 0 || nextY < 0 || nextX >= frameSize || nextY >= frameSize) {
                        continue;
                    }
                    const next = nextY * frameSize + nextX;
                    if (!pending.has(next)) {
                        continue;
                    }
                    pending.delete(next);
                    stack.push(next);
                    cells.push(next);
                    if (nextY > maxY) {
                        maxY = nextY;
                    }
                }
            }
        }
        components.push({
            cells,
            maxY,
        });
    }
    if (components.length < 2) {
        return;
    }
    let tunicMaxY = -1;
    for (const component of components) {
        if (component.maxY > tunicMaxY) {
            tunicMaxY = component.maxY;
        }
    }
    for (const component of components) {
        if (component.maxY === tunicMaxY) {
            continue;
        }
        for (const cell of component.cells) {
            const localX = cell % frameSize;
            const localY = Math.floor(cell / frameSize);
            const index = pixelIndex(originX + localX, originY + localY, width);
            pixels[index] = zzzWhite.r;
            pixels[index + 1] = zzzWhite.g;
            pixels[index + 2] = zzzWhite.b;
        }
    }
}

function tintSheet(
    source: HTMLImageElement,
    rgb: {
        r: number;
        g: number;
        b: number;
    },
): string {
    const canvas = document.createElement('canvas');
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) {
        return goblinSheet.url;
    }
    context.drawImage(source, 0, 0);
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = imageData.data;
    whitenSleepMarks(pixels, canvas.width, canvas.height);
    for (let index = 0; index < pixels.length; index += 4) {
        if (!isTunicPixel(pixels, index)) {
            continue;
        }
        pixels[index] = rgb.r;
        pixels[index + 1] = rgb.g;
        pixels[index + 2] = rgb.b;
    }
    context.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/png');
}

export function loadGoblinTunics(): Promise<Record<GoblinTunic, string>> {
    if (tintedUrls) {
        return tintedUrls;
    }
    tintedUrls = loadImage(goblinSheet.url).then((image) => {
        const urls = {} as Record<GoblinTunic, string>;
        for (const tunicId of tunicIds) {
            urls[tunicId] = tintSheet(image, tunicPalettes[tunicId]);
        }
        return urls;
    });
    return tintedUrls;
}
