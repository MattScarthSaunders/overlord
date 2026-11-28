import { goblinSheet } from './GoblinSheet.js';

type Rgb = {
    r: number;
    g: number;
    b: number;
};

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

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to load goblin sheet'));
        image.src = url;
    });
}

function tone(base: Rgb, scale: number, add = 0): Rgb {
    const channel = (value: number) => Math.min(255, Math.round(value * scale + add));
    return {
        r: channel(base.r),
        g: channel(base.g),
        b: channel(base.b),
    };
}

/** Highlight, base, shadow, outline: the same steps the build script uses for the grey source. */
function tunicRamp(base: Rgb): Rgb[] {
    return [tone(base, 1.1, 14), base, tone(base, 0.76), tone(base, 0.42)];
}

function packRgb(r: number, g: number, b: number) {
    return (r << 16) | (g << 8) | b;
}

function tintSheet(source: HTMLImageElement, rgb: Rgb): string {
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
    const target = tunicRamp(rgb);
    const swaps = new Map<number, Rgb>();
    goblinSheet.tunicRamp.forEach(([r, g, b], index) => {
        swaps.set(packRgb(r, g, b), target[index]);
    });
    for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index + 3] !== 255) {
            continue;
        }
        const swap = swaps.get(packRgb(pixels[index], pixels[index + 1], pixels[index + 2]));
        if (!swap) {
            continue;
        }
        pixels[index] = swap.r;
        pixels[index + 1] = swap.g;
        pixels[index + 2] = swap.b;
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
