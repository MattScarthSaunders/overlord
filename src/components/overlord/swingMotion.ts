/**
 * Motion for the overlord's rope swing: lowered from above the window (with a
 * little bump as the ropes catch) and reeled back up. Uses the Web Animations
 * API so a new move always starts from wherever the swing is right now.
 */

/** Freeze any running animation into the inline style, then drop it. */
function settle(el: HTMLElement) {
    for (const animation of el.getAnimations()) {
        try {
            animation.commitStyles();
        } catch {
            // Element not rendered; nothing to keep.
        }
        animation.cancel();
    }
}

function currentTransform(el: HTMLElement): string {
    const value = getComputedStyle(el).transform;
    return value && value !== 'none' ? value : 'translateY(0)';
}

async function finish(animation: Animation) {
    try {
        await animation.finished;
        animation.commitStyles();
        animation.cancel();
    } catch {
        // Interrupted by a newer move; it takes over from here.
    }
}

/** Lower the swing into place: a long descent, then a bump as the ropes catch. */
export async function lowerSwing(swing: HTMLElement, duration = 1250) {
    settle(swing);
    const descent = swing.animate([
        { transform: currentTransform(swing), easing: 'cubic-bezier(0.3, 0.2, 0.45, 1)' },
        { transform: 'translateY(9px)', offset: 0.72, easing: 'ease-in-out' },
        { transform: 'translateY(-4px)', offset: 0.86, easing: 'ease-in-out' },
        { transform: 'translateY(0)' },
    ], { duration, fill: 'forwards' });
    // He squashes into the cushion as the ropes go taut.
    const rider = swing.querySelector<HTMLElement>('[data-rider]');
    rider?.animate([
        { transform: 'none' },
        { transform: 'scale(1.06, 0.92)', offset: 0.35 },
        { transform: 'scale(0.98, 1.03)', offset: 0.7 },
        { transform: 'none' },
    ], { duration: 420, delay: duration * 0.66, easing: 'ease-out' });
    await finish(descent);
}

/** Reel the swing up out of sight: a little dip first, then up it goes. */
export async function raiseSwing(swing: HTMLElement, to = 'translateY(-100vh)', duration = 700) {
    settle(swing);
    const ascent = swing.animate([
        { transform: currentTransform(swing), easing: 'ease-out' },
        { transform: 'translateY(6px)', offset: 0.16, easing: 'cubic-bezier(0.55, 0, 0.85, 0.4)' },
        { transform: to },
    ], { duration, fill: 'forwards' });
    await finish(ascent);
}

function fade(el: HTMLElement, from: number, to: number, duration: number) {
    return el.animate([{ opacity: from }, { opacity: to }], { duration, fill: 'forwards', easing: 'ease' }).finished;
}

/** Bring the overlord's panel in: backdrop and scroll fade, the swing descends. */
export async function arriveOverlord(root: HTMLElement) {
    const fading = [...root.querySelectorAll<HTMLElement>('[data-fade]')].map((el) => fade(el, 0, 1, 320));
    const swing = root.querySelector<HTMLElement>('[data-swing]');
    await Promise.all([...fading, swing ? lowerSwing(swing) : null]);
}

/** Send the overlord's panel away: the swing is reeled up as the rest fades. */
export async function departOverlord(root: HTMLElement) {
    const fading = [...root.querySelectorAll<HTMLElement>('[data-fade]')].map((el) => fade(el, 1, 0, 380));
    const swing = root.querySelector<HTMLElement>('[data-swing]');
    await Promise.all([...fading, swing ? raiseSwing(swing) : null]);
}
