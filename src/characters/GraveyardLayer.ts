import nearTreesUrl from '../assets/forestBackground/2.png';
import { skeletonPileForDeadCount } from '../assets/skeleton-pile/SkeletonPileSheet.js';
import { getParallaxScroll, onParallaxScroll } from '../forest/parallaxScroll.js';
import { fireInStage } from './CampLife.js';
import { ghostFrameCount, ghostFrames } from './ghost.js';

/**
 * The thread view's dead: headstones in the ground among the near trees
 * behind the fire, half sunk in drifting fog. The more dead, the further the
 * graveyard spreads across the scene (in the same steps as the old skeleton
 * pile: one, a few, many, a horde). Every stone is clickable; any of them
 * opens the list of the fallen.
 *
 * The stones belong to the backdrop's near-tree layer: they're placed in its
 * picture's pixels and scroll with it, so they stand on its ground, either in
 * the gaps between trunks or at a trunk's foot, never up on a trunk.
 *
 * The stage is drawn over the backdrop, so a stone that scrolls behind the
 * fire would cover the flames; those fade out while they're there.
 */

// The near-tree layer (ForestBackdrop's second): its picture's size, and
// how fast it scrolls.
const layerWidth = 1800;
const layerHeight = 1000;
const layerParallax = 0.7;
// Its ground, in picture rows: the back edge is where each gap between
// trunks ends (measured from the picture); a stone in front of a trunk
// stands at least this far down, past the roots; the front ground layer
// covers everything below the last row.
const trunkFootRow = 736;
const frontRow = 764;
// A column counts as open (no trunk) if the gap reaches this far down.
const openGapRow = 640;

type Tier = 'one' | 'few' | 'many' | 'huge';

// How far the graveyard reaches either side of the fire, as a share of the
// screen's width, and the most stones it shows.
const tiers: Record<Tier, { reach: number; maxStones: number }> = {
    one: { reach: 0.13, maxStones: 1 },
    few: { reach: 0.27, maxStones: 14 },
    many: { reach: 0.4, maxStones: 29 },
    huge: { reach: 0.56, maxStones: 42 },
};

// Stones are drawn at this many screen px per art px, at a 1000px-tall window.
const artScale = 3.4;

// A buried thread's ghost: how long it takes to rise out of sight, how high
// it goes (in near-tree picture rows), and how long each frame of its tail's
// wiggle shows. Its grave sinks away once it's out.
const ghostRiseMs = 4200;
const ghostRiseRows = 620;
const ghostFrameMs = 130;
const graveSinkMs = 1400;

type Shape = 'round' | 'cross' | 'slab' | 'peak';

type Stone = {
    /** Where its foot is, in the near-tree picture's pixels. */
    x: number;
    row: number;
    /** 0 at the front of the ground, 1 right back at the trees. */
    depth: number;
    el: HTMLCanvasElement;
};

/** For each column of the near-tree picture, the lowest row you can see past it. */
let gapBottoms: Promise<Int16Array> | null = null;

function loadGapBottoms(): Promise<Int16Array> {
    gapBottoms ??= new Promise((resolve) => {
        const image = new Image();
        image.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(image, 0, 0);
            const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const bottoms = new Int16Array(width).fill(-1);
            for (let x = 0; x < width; x += 1) {
                for (let y = height - 1; y >= 0; y -= 1) {
                    if (data[(y * width + x) * 4 + 3] === 0) {
                        bottoms[x] = y;
                        break;
                    }
                }
            }
            resolve(bottoms);
        };
        // Unreadable: treat it all as trunk feet (stones stay well forward).
        image.onerror = () => resolve(new Int16Array(layerWidth).fill(-1));
        image.src = nearTreesUrl;
    });
    return gapBottoms;
}

/**
 * The highest row a stone `half` px wide can stand at with its foot at
 * column x: just below the gap's ground if it's between trunks, or down at a
 * trunk's foot if any of it is in front of one.
 */
function backmostRow(bottoms: Int16Array, x: number, half: number): number {
    let row = 0;
    for (let dx = -half; dx <= half; dx += 1) {
        const column = ((Math.round(x + dx) % layerWidth) + layerWidth) % layerWidth;
        const bottom = bottoms[column] ?? -1;
        if (bottom < openGapRow) {
            return trunkFootRow;
        }
        row = Math.max(row, bottom + 6);
    }
    return Math.min(row, frontRow);
}

const palette = {
    outline: '#15181a',
    light: '#8f989a',
    mid: '#6a7375',
    dark: '#4a5254',
    carve: '#2f3537',
    moss: '#4f6b3a',
    earth: '#2a2420',
};

/** A small seeded random, so the same count always lays out the same graveyard. */
function seeded(seed: number) {
    let state = (seed * 7919 + 104729) % 233280;
    return () => {
        state = (state * 9301 + 49297) % 233280;
        return state / 233280;
    };
}

/** One headstone, drawn at 1px per art pixel (scaled up by CSS). */
function drawStone(random: () => number): HTMLCanvasElement {
    const shapes: Shape[] = ['round', 'round', 'cross', 'slab', 'peak'];
    const shape = shapes[Math.floor(random() * shapes.length)]!;
    const width = 9 + Math.floor(random() * 3);
    const height = 14 + Math.floor(random() * 7);
    const tilt = Math.floor(random() * 3) - 1;
    const half = Math.floor(width / 2);
    const artW = width + 6;
    const artH = height + 4;
    const cx = Math.floor(artW / 2);
    const grid: Array<Array<string | null>> = Array.from({ length: artH }, () => Array(artW).fill(null));
    const put = (x: number, y: number, color: string) => {
        if (x >= 0 && x < artW && y >= 0 && y < artH) {
            grid[y]![x] = color;
        }
    };
    const inside = (dx: number, dy: number): boolean => {
        switch (shape) {
            case 'round':
                if (dy < half) {
                    return dx * dx + (half - dy) * (half - dy) <= half * half + half;
                }
                return Math.abs(dx) <= half;
            case 'peak':
                return Math.abs(dx) <= Math.min(half, dy + 1);
            case 'cross': {
                const arm = Math.floor(height * 0.3);
                return Math.abs(dx) <= 1 || (dy >= arm && dy <= arm + 2 && Math.abs(dx) <= half);
            }
            default:
                return Math.abs(dx) <= half && !(dy === 0 && dx === half);
        }
    };
    const top = 1;
    for (let dy = 0; dy <= height; dy += 1) {
        // Leaning stones shift their top half over.
        const lean = tilt && dy < height / 2 ? tilt : 0;
        for (let dx = -half; dx <= half; dx += 1) {
            if (!inside(dx, dy)) {
                continue;
            }
            const edgeLeft = !inside(dx - 1, dy);
            const edgeRight = !inside(dx + 1, dy);
            let color = edgeLeft ? palette.light : edgeRight ? palette.dark : palette.mid;
            if (dy > height - 4 && random() < 0.4) {
                color = palette.moss;
            }
            put(cx + dx + lean, top + dy, color);
        }
    }
    if (shape !== 'cross') {
        // An engraving across the face.
        const row = top + Math.max(4, Math.floor(height * 0.38));
        for (let dx = -half + 2; dx <= half - 2; dx += 1) {
            put(cx + dx, row, palette.carve);
            put(cx + dx, row + 2, dx % 2 ? palette.carve : palette.mid);
        }
    }
    // A mound of earth at its foot.
    for (let dx = -half - 1; dx <= half + 1; dx += 1) {
        put(cx + dx, top + height + 1, palette.earth);
    }
    const canvas = document.createElement('canvas');
    canvas.width = artW;
    canvas.height = artH;
    const ctx = canvas.getContext('2d')!;
    for (let y = 0; y < artH; y += 1) {
        for (let x = 0; x < artW; x += 1) {
            let color = grid[y]![x];
            if (!color) {
                const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ox, oy]) => grid[y + oy!]?.[x + ox!]);
                if (!near) {
                    continue;
                }
                color = palette.outline;
            }
            ctx.fillStyle = color;
            ctx.fillRect(x, y, 1, 1);
        }
    }
    // Drawn at a 1000px-tall window's size; scaled to the window by transform.
    canvas.style.width = `${artW * artScale}px`;
    canvas.style.height = `${artH * artScale}px`;
    return canvas;
}

export class GraveyardLayer {

    private root: HTMLElement;
    private stageRoot: HTMLElement;
    private fogBack: HTMLElement;
    private fogFront: HTMLElement;
    private labelEl: HTMLElement;
    private stones: Stone[] = [];
    private tier: Tier | null = null;
    private shown = 0;
    private layoutToken = 0;
    private onOpen: () => void;
    private unsubscribeScroll: () => void;
    /** The grave a ghost has just left: it goes when the count next drops. */
    private emptied: Stone | null = null;
    private ghosts = new Set<{ el: HTMLElement; frame: number }>();

    constructor(stageRoot: HTMLElement, onOpen: () => void) {
        this.stageRoot = stageRoot;
        this.onOpen = onOpen;
        this.root = document.createElement('div');
        this.root.className = 'graveyard-layer';
        this.root.hidden = true;
        this.fogBack = document.createElement('div');
        this.fogBack.className = 'graveyard-fog is-back';
        this.fogFront = document.createElement('div');
        this.fogFront.className = 'graveyard-fog is-front';
        this.labelEl = document.createElement('div');
        this.labelEl.className = 'graveyard-label';
        this.root.append(this.fogBack, this.fogFront, this.labelEl);
        stageRoot.prepend(this.root);
        this.unsubscribeScroll = onParallaxScroll(() => this.reflow());
    }

    destroy() {
        this.layoutToken += 1;
        this.unsubscribeScroll();
        this.root.remove();
        for (const ghost of this.ghosts) {
            cancelAnimationFrame(ghost.frame);
            ghost.el.remove();
        }
        this.ghosts.clear();
    }

    /**
     * A thread's been buried: its ghost rises from one of the graves (any
     * that can be seen) up into the sky, and that grave sinks away with the
     * next, smaller count.
     */
    releaseGhost() {
        const view = this.view();
        const visible = this.stones.filter((stone) => !stone.el.classList.contains('is-behind-fire'));
        const pool = visible.length ? visible : this.stones;
        const stone = pool[Math.floor(Math.random() * pool.length)];
        if (!view || !stone) {
            return;
        }
        this.emptied = stone;
        const pictures = ghostFrames();
        const canvas = document.createElement('canvas');
        canvas.width = pictures[0]!.width;
        canvas.height = pictures[0]!.height;
        const ctx = canvas.getContext('2d')!;
        const el = document.createElement('div');
        el.className = 'graveyard-ghost';
        el.appendChild(canvas);
        // On the stage, not in the layer: it goes on rising if the last grave goes.
        this.stageRoot.appendChild(el);
        const ghost = { el, frame: 0 };
        this.ghosts.add(ghost);
        // It rises from the grave's foot, a little to one side or the other.
        const sway = Math.random() < 0.5 ? -1 : 1;
        const startedAt = performance.now();
        let shownFrame = -1;
        const step = (now: number) => {
            const elapsed = now - startedAt;
            const progress = Math.min(1, elapsed / ghostRiseMs);
            const current = this.view();
            if (progress >= 1 || !current) {
                this.ghosts.delete(ghost);
                el.remove();
                return;
            }
            const frame = Math.floor(elapsed / ghostFrameMs) % ghostFrameCount;
            if (frame !== shownFrame) {
                shownFrame = frame;
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(pictures[frame]!, 0, 0);
            }
            // Slow out of the ground, then drifting faster up and away.
            const rise = ghostRiseRows * progress ** 1.5;
            const drift = sway * (Math.sin(progress * Math.PI * 2.4) * 14 + progress * 40);
            const { x, y } = this.toStage(current, stone.x + drift, stone.row - rise);
            // Growing out of the grave, and smaller as it goes off into the distance.
            const emerge = Math.min(1, progress / 0.12);
            const scale = current.k * (1 - stone.depth * 0.4) * (0.55 + 0.45 * emerge) * (1 - 0.35 * progress);
            const fadeIn = Math.min(1, progress / 0.1);
            const fadeOut = Math.min(1, (1 - progress) / 0.35);
            el.style.left = `${x}px`;
            el.style.top = `${y}px`;
            el.style.transform = `translate(-50%, -100%) scale(${scale}) rotate(${Math.sin(progress * Math.PI * 2.4) * sway * 4}deg)`;
            el.style.opacity = `${0.78 * fadeIn * fadeOut}`;
            ghost.frame = requestAnimationFrame(step);
        };
        canvas.style.width = `${canvas.width * artScale}px`;
        canvas.style.height = `${canvas.height * artScale}px`;
        el.style.opacity = '0';
        ghost.frame = requestAnimationFrame(step);
    }

    /** How many have fallen (0 hides the graveyard). */
    setDead(count: number) {
        const tier = skeletonPileForDeadCount(count);
        const emptied = this.emptied;
        this.emptied = null;
        // One fewer than shown, and a ghost has just left one of them: that
        // grave sinks away and the rest stay where they are.
        const shownNow = tier ? Math.min(count, tiers[tier].maxStones) : 0;
        if (emptied && this.stones.includes(emptied) && shownNow === this.shown - 1 && (!tier || tier === this.tier)) {
            this.sink(emptied);
            this.shown = shownNow;
            if (!tier) {
                // The last of them: the graveyard goes once its grave has.
                const token = ++this.layoutToken;
                this.labelEl.textContent = '';
                setTimeout(() => {
                    if (token === this.layoutToken) {
                        this.setDead(0);
                    }
                }, graveSinkMs);
                return;
            }
            this.labelEl.textContent = count === 1 ? '1 fallen' : `${count} fallen`;
            return;
        }
        this.root.hidden = !tier;
        // At its biggest, it has its own sound (src/audio/ambience.ts).
        this.root.classList.toggle('is-biggest', tier === 'huge');
        this.labelEl.textContent = count === 1 ? '1 fallen' : `${count} fallen`;
        if (!tier) {
            this.layoutToken += 1;
            this.clearStones();
            this.tier = null;
            this.shown = 0;
            return;
        }
        const shown = Math.min(count, tiers[tier].maxStones);
        if (tier !== this.tier || shown !== this.shown) {
            this.tier = tier;
            this.shown = shown;
            void this.layOut(shown, tier);
        }
    }

    /** Move everything to match the backdrop (after a scroll or resize). */
    reflow() {
        if (!this.tier || !this.stones.length) {
            return;
        }
        const view = this.view();
        if (!view) {
            return;
        }
        const fire = fireInStage(this.stageRoot);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const stone of this.stones) {
            const { x, y } = this.toStage(view, stone.x, stone.row);
            const scale = view.k * (1 - stone.depth * 0.4);
            stone.el.style.left = `${x}px`;
            stone.el.style.top = `${y}px`;
            stone.el.style.transform = `translate(-50%, -100%) scale(${scale})`;
            // Behind the fire: it would cover the flames, so it fades away.
            const halfWidth = (stone.el.width * artScale * scale) / 2;
            const hidden = Boolean(fire && Math.abs(x - fire.x) < fire.halfWidth + halfWidth + 4);
            stone.el.classList.toggle('is-behind-fire', hidden);
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
        }
        const top = minY - 90 * view.k;
        const bottom = maxY + 16 * view.k;
        for (const fog of [this.fogBack, this.fogFront]) {
            fog.style.left = `${minX - 140}px`;
            fog.style.width = `${maxX - minX + 280}px`;
            fog.style.top = `${top}px`;
            fog.style.height = `${bottom - top}px`;
        }
    }

    /** The backdrop in stage pixels: its corner, width, and picture scale. */
    private view() {
        const shell = this.stageRoot.closest('.app-shell');
        if (!(shell instanceof HTMLElement)) {
            return null;
        }
        const s = shell.getBoundingClientRect();
        const r = this.stageRoot.getBoundingClientRect();
        return {
            left: s.left - r.left,
            top: s.top - r.top,
            width: s.width,
            // The layers are drawn at the window's height.
            k: s.height / layerHeight,
        };
    }

    /** A point in the near-tree picture, as it's drawn now (nearest repeat). */
    private toStage(view: { left: number; top: number; width: number; k: number }, x: number, row: number) {
        const scroll = getParallaxScroll();
        const tile = layerWidth * view.k;
        let screenX = x * view.k - scroll * layerParallax;
        // The picture repeats sideways: use the copy nearest the middle.
        const middle = view.width / 2;
        screenX += Math.round((middle - screenX) / tile) * tile;
        return { x: view.left + screenX, y: view.top + row * view.k };
    }

    /** A grave its ghost has left: it sinks into the ground and is gone. */
    private sink(stone: Stone) {
        this.stones = this.stones.filter((other) => other !== stone);
        stone.el.style.setProperty('--sink-ms', `${graveSinkMs}ms`);
        stone.el.classList.add('is-emptied');
        setTimeout(() => stone.el.remove(), graveSinkMs);
    }

    private clearStones() {
        for (const stone of this.stones) {
            stone.el.remove();
        }
        this.stones = [];
    }

    private async layOut(shown: number, tier: Tier) {
        const token = ++this.layoutToken;
        const bottoms = await loadGapBottoms();
        const view = this.view();
        if (token !== this.layoutToken || !view) {
            return;
        }
        this.clearStones();
        // Centred where the fire is with the scene unscrolled, in picture pixels.
        const middle = view.width / 2 / view.k;
        const reach = Math.max(150, (tiers[tier].reach * view.width) / view.k);
        const fireGap = (fireInStage(this.stageRoot)?.halfWidth ?? 96) / view.k + 30;
        const random = seeded(shown * 31 + tier.length);
        const placed: Stone[] = [];
        for (let index = 0; index < shown; index += 1) {
            const el = drawStone(random);
            // Half its footprint, in picture px.
            const half = Math.ceil((el.width * artScale) / 2) - 2;
            let best: Stone | null = null;
            for (let attempt = 0; attempt < 60 && !best; attempt += 1) {
                // Alternate sides of the fire; a lone stone sits to the left.
                const side = (index + attempt) % 2 === 0 ? -1 : 1;
                const offset = fireGap + random() * Math.max(30, reach - fireGap);
                const x = middle + side * offset;
                const back = backmostRow(bottoms, x, Math.round(half * 0.6));
                // Somewhere between that and the front of the ground, mostly towards the back.
                const row = Math.round(back + (frontRow - back) * random() ** 1.6);
                const crowded = placed.some((other) => Math.abs(other.x - x) < half * 1.1 && Math.abs(other.row - row) < 14);
                if (crowded && attempt < 50) {
                    continue;
                }
                const depth = Math.max(0, Math.min(1, (frontRow - row) / (frontRow - openGapRow)));
                best = { x, row, depth, el };
            }
            if (!best) {
                continue;
            }
            el.className = 'graveyard-stone';
            el.style.zIndex = `${Math.round(best.row) - 400}`;
            // Dim and fogged, more so further back, to sit in the painting.
            el.style.setProperty('--stone-tone', `brightness(${0.76 - best.depth * 0.26}) saturate(0.7) sepia(0.15) hue-rotate(60deg)`);
            el.addEventListener('pointerenter', () => this.hover(el, true));
            el.addEventListener('pointerleave', () => this.hover(el, false));
            el.addEventListener('click', (event) => {
                event.stopPropagation();
                this.onOpen();
            });
            el.addEventListener('dblclick', (event) => event.stopPropagation());
            this.root.appendChild(el);
            placed.push(best);
        }
        this.stones = placed;
        this.reflow();
    }

    private hover(el: HTMLElement, on: boolean) {
        this.root.classList.toggle('is-hover', on);
        if (on) {
            this.labelEl.style.left = el.style.left;
            this.labelEl.style.top = `${parseFloat(el.style.top) - el.getBoundingClientRect().height - 8}px`;
        }
    }

}
