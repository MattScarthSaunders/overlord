import {
    crestField,
    crestInk,
    crestMark,
    crestOutline,
    crestTrim,
    renderPixelArt,
    type Crest,
} from './crestArt.js';

/**
 * A horde's banner: a little flag on a pole stuck in the ground, the
 * provider's mark on its cloth, stirring a little in the wind. Drawn small in
 * the camp (BannerPresenter) and large in the horde's thread view, where it
 * stands in for the campfire (ForestBackdrop).
 *
 * Sampled at 2x like the goblin and fire sheets (finer detail, and the wind
 * moves it in half-pixel steps), every pixel snapped to the banner's own
 * palette. Shown at bannerWidth × bannerHeight and scaled up by whoever shows
 * it.
 */

// The artwork, in art pixels: the pole's foot at the bottom centre.
export const bannerWidth = 36;
export const bannerHeight = 56;

// Canvas pixels per art pixel.
const res = 2;

// The cloth hangs from the crossbar (its top row) down to its swallowtail.
const clothTop = 9;
const clothBottom = 37;

const svgOpen = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bannerWidth} ${bannerHeight}" width="${bannerWidth}" height="${bannerHeight}">`;

const wood = '#6b4423';
const woodDark = '#3f2814';

/** Everything that doesn't move: the pole, its crossbar and knob, the earth at its foot. */
function poleArt(): string {
    const cx = bannerWidth / 2;
    return svgOpen
        + `<ellipse cx="${cx}" cy="${bannerHeight - 1.5}" rx="5.5" ry="1.8" fill="${woodDark}"/>`
        + `<rect x="${cx - 1.2}" y="4" width="2.4" height="${bannerHeight - 5}" fill="${wood}" stroke="${crestOutline}" stroke-width="0.8"/>`
        + `<rect x="5.5" y="6.5" width="25" height="2.4" fill="${wood}" stroke="${crestOutline}" stroke-width="0.8"/>`
        + `<circle cx="${cx}" cy="3.4" r="2.2" fill="${crestTrim}" stroke="${crestOutline}" stroke-width="0.8"/>`
        + '</svg>';
}

/** The cloth, cut in a swallowtail, with the provider's mark. */
function clothArt(crest: Crest): string {
    const cx = bannerWidth / 2;
    const cloth = `M 7 ${clothTop} H 29 V 36 L ${cx} 30.5 L 7 36 Z`;
    return svgOpen
        + `<path d="${cloth}" fill="${crestField[crest]}" stroke="${crestTrim}" stroke-width="2.2"/>`
        + crestMark(crest, cx, 20, 0.78)
        + `<path d="${cloth}" fill="none" stroke="${crestOutline}" stroke-width="0.8"/>`
        + '</svg>';
}

// The wind: a slow ripple running down the cloth. Rows near the crossbar
// barely move; the tails swing about an art pixel either way. A long ripple,
// so neighbouring rows mostly move together and the swallowtail's edges stay
// clean.
const swayPx = 1.4;
const ripplePerSecond = 2.2;
const rippleAlongRow = 0.16;
// Redrawn at most this often (and only when a row has moved a canvas pixel).
const frameMs = 80;

export type BannerArt = {
    stop: () => void;
};

/** Paint the banner onto a canvas and keep its cloth moving until stopped. */
export function showBanner(canvas: HTMLCanvasElement, crest: Crest): BannerArt {
    canvas.width = bannerWidth * res;
    canvas.height = bannerHeight * res;
    const ctx = canvas.getContext('2d');
    let pole: HTMLCanvasElement | null = null;
    let cloth: HTMLCanvasElement | null = null;
    let raf = 0;
    let lastDrawn = -Infinity;
    let lastKey = '';
    let stopped = false;
    // Each banner catches the wind at its own moment.
    const phase = Math.random() * Math.PI * 2;

    function offsets(seconds: number): number[] {
        const rows: number[] = [];
        for (let y = clothTop * res; y < clothBottom * res; y++) {
            const artY = y / res;
            const down = (artY - clothTop) / (clothBottom - clothTop);
            rows.push(Math.round(swayPx * res * down * Math.sin(phase + seconds * ripplePerSecond - artY * rippleAlongRow)));
        }
        return rows;
    }

    function draw(rows: number[]) {
        if (!ctx || !pole || !cloth) {
            return;
        }
        const width = bannerWidth * res;
        ctx.clearRect(0, 0, width, bannerHeight * res);
        ctx.drawImage(pole, 0, 0);
        // The cloth a row at a time, each nudged sideways by the wind.
        for (const [index, dx] of rows.entries()) {
            const y = clothTop * res + index;
            ctx.drawImage(cloth, 0, y, width, 1, dx, y, width, 1);
        }
    }

    function tick(ts: number) {
        if (stopped) {
            return;
        }
        raf = requestAnimationFrame(tick);
        if (ts - lastDrawn < frameMs) {
            return;
        }
        lastDrawn = ts;
        const rows = offsets(ts / 1000);
        const key = rows.join(',');
        if (key !== lastKey) {
            lastKey = key;
            draw(rows);
        }
    }

    void Promise.all([
        renderPixelArt(poleArt(), bannerWidth * res, bannerHeight * res, [wood, woodDark, crestTrim, crestOutline]),
        renderPixelArt(clothArt(crest), bannerWidth * res, bannerHeight * res, [crestField[crest], ...crestInk[crest], crestTrim, crestOutline]),
    ]).then(([poleLayer, clothLayer]) => {
        if (stopped) {
            return;
        }
        pole = poleLayer;
        cloth = clothLayer;
        raf = requestAnimationFrame(tick);
    });

    return {
        stop() {
            stopped = true;
            cancelAnimationFrame(raf);
        },
    };
}
