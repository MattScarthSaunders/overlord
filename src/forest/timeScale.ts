/**
 * How fast time runs in the camp: 1 normally, less while it's slowed (a
 * goblin held over the fire, see GoblinGrab). Whatever moves by the clock (the
 * goblins' frames and walking, a falling goblin, the backdrop fire) scales
 * its time step by this. While slowed, the html element has `time-slowed`,
 * which drains the colour from the scene (styles.css).
 */

// How quickly it eases to a new speed (per second): about a third of a second.
const easeRate = 9;

let scale = 1;
let target = 1;
let raf = 0;
let lastTs = 0;

export function timeScale(): number {
    return scale;
}

/** Ease time to run at `to` (1 is normal speed). */
export function setTimeScale(to: number) {
    target = Math.max(0.01, Math.min(1, to));
    document.documentElement.classList.toggle('time-slowed', target < 1);
    if (!raf) {
        lastTs = 0;
        raf = requestAnimationFrame(step);
    }
}

function step(ts: number) {
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    scale += (target - scale) * (1 - Math.exp(-easeRate * dt));
    if (Math.abs(target - scale) < 0.002) {
        scale = target;
        raf = 0;
        return;
    }
    raf = requestAnimationFrame(step);
}
