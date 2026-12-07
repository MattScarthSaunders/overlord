/**
 * A puff of smoke, in pixel art: what's left of a goblin burnt up in the fire
 * (GoblinGrab). A few round billows swell and drift up, then thin away.
 */

// Art pixels; drawn at this many css px each.
const size = 30;
const pixel = 3;
const frameCount = 6;
const lifeMs = 900;
// How far it drifts up over its life (css px).
const rise = 46;

const colors = {
    outline: '#3c3b3a',
    dark: '#6e6c69',
    mid: '#9d9b97',
    light: '#cfcdc8',
};

// The billows: centre (from the middle of the picture) and radius, grown each frame.
const billows: Array<[number, number, number]> = [
    [0, 2, 5],
    [-5, 0, 4],
    [5, -1, 4],
    [-2, -5, 4],
    [3, -6, 3],
];

let frames: HTMLCanvasElement[] | null = null;

function puffFrames(): HTMLCanvasElement[] {
    frames ??= Array.from({ length: frameCount }, (_, index) => drawFrame(index / (frameCount - 1)));
    return frames;
}

/** One moment of the puff: t from 0 (just burst) to 1 (thinned away). */
function drawFrame(t: number): HTMLCanvasElement {
    const grid: Array<Array<string | null>> = Array.from({ length: size }, () => Array(size).fill(null));
    const middle = size / 2;
    const grow = 0.55 + t * 0.75;
    // Late on, billows break up: the smallest go first.
    const kept = billows.filter(([, , r]) => r * (1 - t) > 0.9 || t < 0.6);
    for (const [bx, by, r] of kept) {
        const radius = r * grow * (t > 0.6 ? 1 - (t - 0.6) * 0.9 : 1);
        const cx = middle + bx * (0.8 + t * 0.5);
        const cy = middle + by * (0.8 + t * 0.5) - t * 3;
        for (let y = 0; y < size; y += 1) {
            for (let x = 0; x < size; x += 1) {
                const dx = x + 0.5 - cx;
                const dy = y + 0.5 - cy;
                const d = Math.hypot(dx, dy);
                if (d > radius) {
                    continue;
                }
                // Lit from the top left, shaded bottom right.
                const shade = (dx + dy) / (radius * 1.4);
                grid[y]![x] = shade < -0.35 ? 'light' : shade < 0.35 ? 'mid' : 'dark';
            }
        }
    }
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            let cell = grid[y]![x];
            if (!cell) {
                const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ox, oy]) => grid[y + oy!]?.[x + ox!]);
                if (!near) {
                    continue;
                }
                cell = 'outline';
            }
            ctx.fillStyle = colors[cell as keyof typeof colors];
            ctx.fillRect(x, y, 1, 1);
        }
    }
    return canvas;
}

/** A puff of smoke with its middle at (x, y) in `parent`'s px; gone by itself. */
export function puffOfSmoke(parent: HTMLElement, x: number, y: number) {
    const pictures = puffFrames();
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.className = 'smoke-puff';
    canvas.style.width = `${size * pixel}px`;
    canvas.style.height = `${size * pixel}px`;
    parent.appendChild(canvas);
    const ctx = canvas.getContext('2d')!;
    const startedAt = performance.now();
    let shown = -1;
    const step = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / lifeMs);
        if (progress >= 1 || !canvas.isConnected) {
            canvas.remove();
            return;
        }
        const frame = Math.min(frameCount - 1, Math.floor(progress * frameCount));
        if (frame !== shown) {
            shown = frame;
            ctx.clearRect(0, 0, size, size);
            ctx.drawImage(pictures[frame]!, 0, 0);
        }
        canvas.style.left = `${x}px`;
        canvas.style.top = `${y - rise * progress ** 0.7}px`;
        canvas.style.opacity = `${Math.min(1, (1 - progress) / 0.45)}`;
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
