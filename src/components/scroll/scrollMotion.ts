/**
 * Scrolls arriving and leaving: a scroll comes in rolled up and unrolls
 * downwards from its top roll (the bottom roll turning as the paper comes off
 * it), its banner unfurls, and its runes slide out from under the roll. Going,
 * it all happens backwards: runes in, banner furled, rolled up, and away.
 *
 * Used by ScrollPanel and the thread terminal (which drops in from the top of
 * the window first, rolled up). A scroll unrolls itself when it mounts; to
 * roll it up as it goes, wrap it in `<Transition :css="false" @leave="rollAway">`.
 */
import type { ScrollArt } from './scrollArt.js';

export type ScrollParts = {
    art: ScrollArt;
    /** The writing, clipped to the paper that's out. */
    content: HTMLElement;
    /** The banner hanging over the top roll. */
    banner?: HTMLElement | null;
    /** The runes tucked under the top roll. */
    runes?: HTMLElement | null;
    /**
     * The whole scroll, to drop it in rolled up from above the top of the
     * window (and pull it back up there as it goes) instead of unrolling in place.
     */
    dropFrom?: HTMLElement | null;
};

const unrollMs = 460;
const rollUpMs = 300;
const dropMs = 420;
const liftMs = 280;
/** The bottom roll, from its lower edge to where the writing stops, in CSS px. */
const bottomRollPx = 30;

const parts = new WeakMap<Element, ScrollParts>();

function reducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Mark `root` as a scroll that can roll away (see rollAway). */
export function registerScroll(root: HTMLElement, scroll: ScrollParts) {
    root.dataset.scroll = '';
    parts.set(root, scroll);
}

/** Unroll from closed to open. */
export function unrollScroll(scroll: ScrollParts): Promise<void> {
    if (reducedMotion()) {
        open(scroll, 1);
        return Promise.resolve();
    }
    open(scroll, 0);
    // Dropping in: rolled up, from above the window, with a little bounce as it lands.
    let landed = 0;
    if (scroll.dropFrom) {
        landed = dropMs;
        scroll.dropFrom.animate([
            { translate: `0 ${-aboveWindow(scroll.dropFrom)}px`, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
            { translate: '0 8px', offset: 0.72, easing: 'ease-out' },
            { translate: '0 -3px', offset: 0.88, easing: 'ease-in-out' },
            { translate: '0 0' },
        ], { duration: dropMs, fill: 'backwards' });
    }
    scroll.banner?.animate(bannerUnfurl, {
        duration: 300,
        delay: landed + 60,
        easing: 'steps(6, end)',
        fill: 'backwards',
    });
    scroll.runes?.animate(runesOut, {
        duration: 260,
        delay: landed + unrollMs - 80,
        easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)',
        fill: 'backwards',
    });
    return tween(unrollMs, (t) => open(scroll, 1 - (1 - t) ** 3), landed);
}

/** How far up `el` must go to be clear of the top of the window (rolled up, with its banner). */
function aboveWindow(el: HTMLElement): number {
    return Math.ceil(el.getBoundingClientRect().top) + 160;
}

/** A Transition leave hook: roll the scroll in `el` up, then take it away. */
export function rollAway(el: Element, done: () => void) {
    const root = el instanceof HTMLElement && el.dataset.scroll !== undefined
        ? el
        : el.querySelector<HTMLElement>('[data-scroll]');
    const scroll = root ? parts.get(root) : undefined;
    if (!scroll || reducedMotion()) {
        done();
        return;
    }
    const dimmed = getComputedStyle(el).backgroundColor;
    const backdrop = dimmed && dimmed !== 'rgba(0, 0, 0, 0)'
        ? (el as HTMLElement).animate(
            [{ backgroundColor: dimmed }, { backgroundColor: 'rgba(0, 0, 0, 0)' }],
            { duration: rollUpMs + 260, easing: 'ease-in', fill: 'forwards' },
        ).finished
        : Promise.resolve();
    scroll.runes?.animate(runesOut, { duration: 140, direction: 'reverse', easing: 'ease-in', fill: 'forwards' });
    scroll.banner?.animate(bannerUnfurl, {
        duration: 200,
        direction: 'reverse',
        easing: 'steps(5, end)',
        fill: 'forwards',
    });
    const rolled = tween(rollUpMs, (t) => open(scroll, 1 - t * t), 80);
    // Rolled up, it's lifted away: back up out of the window if it dropped in.
    const lifted = root ?? (el as HTMLElement);
    const away = rolled.then(() => (scroll.dropFrom
        ? scroll.dropFrom.animate(
            [{ translate: '0 0' }, { translate: `0 ${-aboveWindow(scroll.dropFrom)}px` }],
            { duration: liftMs, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' },
        )
        : lifted.animate(
            [{ translate: '0 0', opacity: 1 }, { translate: '0 -40px', opacity: 0 }],
            { duration: 200, easing: 'ease-in', fill: 'forwards' },
        )).finished);
    void Promise.all([away, backdrop]).catch(() => undefined).finally(done);
}

// Moved with `translate`, which adds to the banners' and docks' own centring transforms.
// The banner drops in on its pole, then the cloth rolls down from it.
const bannerUnfurl: Keyframe[] = [
    { translate: '0 -24px', clipPath: 'inset(0 0 calc(100% - 14px) 0)', offset: 0 },
    { translate: '0 0', clipPath: 'inset(0 0 calc(100% - 14px) 0)', offset: 0.3 },
    { translate: '0 0', clipPath: 'inset(0 0 0 0)', offset: 1 },
];

// Out from under the top roll. They fade too: once the sheet's rolled up there's
// no paper over where they sit.
const runesOut: Keyframe[] = [
    { translate: '-48px 0', opacity: 0 },
    { translate: '-24px 0', opacity: 1, offset: 0.4 },
    { translate: '0 0', opacity: 1 },
];

function open(scroll: ScrollParts, fraction: number) {
    const bottom = scroll.art.setOpen(fraction);
    const content = scroll.content;
    if (fraction >= 1) {
        content.style.clipPath = '';
        return;
    }
    // Clip the writing to the paper above the bottom roll.
    const contentBottom = content.offsetTop + content.offsetHeight;
    const hidden = Math.max(0, contentBottom - (bottom - bottomRollPx));
    content.style.clipPath = `inset(0 0 ${Math.min(hidden, content.offsetHeight)}px 0)`;
}

/** Call `step` with 0..1 over `ms` (after `delay`), once per frame. */
function tween(ms: number, step: (t: number) => void, delay = 0): Promise<void> {
    return new Promise((resolve) => {
        const start = performance.now() + delay;
        const frame = (now: number) => {
            const t = Math.min(1, Math.max(0, (now - start) / ms));
            step(t);
            if (t < 1) {
                requestAnimationFrame(frame);
            } else {
                resolve();
            }
        };
        requestAnimationFrame(frame);
    });
}
