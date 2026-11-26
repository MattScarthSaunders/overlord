import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import { setParallaxScroll } from '../forest/parallaxScroll.js';

/**
 * Grab the scene and drag it sideways to scroll; flick it and it glides on,
 * slowing down. Past either end it stretches with growing resistance and
 * springs back when let go (with nothing to scroll, it just gives a little
 * and settles back). Wheel and trackpad scrolling still work as usual.
 *
 * A press only turns into a drag once it moves a few pixels, so clicks on
 * goblins and campfires still work; the click that ends a drag is swallowed.
 *
 * The position can run past the ends while stretching: the scroller sits at
 * its end and the content is shifted the rest of the way, and the backdrop's
 * parallax follows the whole of it.
 */

// How far a press moves before it counts as a drag (px).
const dragThreshold = 6;
// Gliding: share of speed kept per ms (lower stops sooner).
const glideKeep = 0.9955;
// Below this speed (px/ms) gliding stops.
const restSpeed = 0.015;
// The spring back from past an end: how stiff (per ms) and how damped
// (a little under critical, so it overshoots a touch: a soft bounce).
const springRate = 0.016;
const springDamping = 1.45 * springRate;
// Velocity is measured over the last this-many ms of the drag.
const velocityWindowMs = 90;
// Presses on these never start a drag.
const noDrag = 'input, textarea, select, [contenteditable], .xterm, [data-no-drag]';

// Easing to a held spot (see holdAt): critically damped, so no overshoot.
const holdRate = 0.012;

type State = 'idle' | 'pressed' | 'dragging' | 'gliding';

export function useDragScroll(
    scrollerRef: Ref<HTMLElement | null>,
    contentRef: Ref<HTMLElement | null>,
) {
    let state: State = 'idle';
    /** Where we are, including any stretch past the ends. */
    let position = 0;
    let velocity = 0;
    let pointerId = -1;
    let pressX = 0;
    let pressPosition = 0;
    let samples: Array<{ t: number; x: number }> = [];
    let raf = 0;
    let lastTs = 0;
    let swallowClick = false;
    /** A spot to ease to and stay at (may be past the ends), or none. */
    let holdTarget: number | null = null;

    function maxScroll(): number {
        const scroller = scrollerRef.value;
        const content = contentRef.value;
        if (!scroller || !content) {
            return 0;
        }
        // offsetWidth ignores the stretch's transform.
        return Math.max(0, content.offsetWidth - scroller.clientWidth);
    }

    /** Resistance past an end: the further you pull, the less it gives. */
    function stretch(distance: number): number {
        const give = (scrollerRef.value?.clientWidth ?? 800) * 0.45;
        return (1 - 1 / ((distance * 0.55) / give + 1)) * give;
    }

    function apply(next: number) {
        const scroller = scrollerRef.value;
        const content = contentRef.value;
        if (!scroller || !content) {
            return;
        }
        position = next;
        const max = maxScroll();
        const within = Math.max(0, Math.min(max, next));
        const past = next - within;
        if (Math.abs(scroller.scrollLeft - within) > 0.5) {
            scroller.scrollLeft = within;
        }
        content.style.transform = Math.abs(past) > 0.1 ? `translateX(${-past}px)` : '';
        setParallaxScroll(next);
    }

    /** For the scroller's scroll event: wheel and trackpad scrolling. */
    function onScroll() {
        const scroller = scrollerRef.value;
        if (!scroller || state !== 'idle' || holdTarget !== null) {
            return;
        }
        position = scroller.scrollLeft;
        setParallaxScroll(position);
    }

    function stopGlide() {
        cancelAnimationFrame(raf);
        raf = 0;
        lastTs = 0;
    }

    function onPointerDown(event: PointerEvent) {
        if (event.button !== 0 || !(event.target instanceof Element) || event.target.closest(noDrag)) {
            return;
        }
        // Catch it mid-glide (or mid-bounce) where it is.
        stopGlide();
        holdTarget = null;
        velocity = 0;
        state = 'pressed';
        pointerId = event.pointerId;
        pressX = event.clientX;
        pressPosition = position;
        samples = [{ t: event.timeStamp, x: position }];
        // Follow the press wherever it goes until it's let go, even off the
        // scene (pointer capture alone doesn't always hold in Electron).
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('blur', onBlur);
    }

    function unfollow() {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('blur', onBlur);
    }

    /** The window lost focus mid-drag: let go where it is. */
    function onBlur() {
        if (pointerId !== -1) {
            onPointerUp(new PointerEvent('pointercancel', { pointerId }));
        }
    }

    function onPointerMove(event: PointerEvent) {
        if (event.pointerId !== pointerId || (state !== 'pressed' && state !== 'dragging')) {
            return;
        }
        const dx = event.clientX - pressX;
        if (state === 'pressed') {
            if (Math.abs(dx) < dragThreshold) {
                return;
            }
            state = 'dragging';
            try {
                scrollerRef.value?.setPointerCapture(pointerId);
            } catch {
                // The window listeners carry the drag anyway.
            }
            scrollerRef.value?.classList.add('is-dragging');
        }
        const max = maxScroll();
        const raw = pressPosition - dx;
        const next = raw < 0 ? -stretch(-raw) : raw > max ? max + stretch(raw - max) : raw;
        apply(next);
        samples.push({ t: event.timeStamp, x: next });
        while (samples.length > 2 && event.timeStamp - samples[0]!.t > velocityWindowMs) {
            samples.shift();
        }
    }

    function onPointerUp(event: PointerEvent) {
        if (event.pointerId !== pointerId) {
            return;
        }
        pointerId = -1;
        unfollow();
        if (state !== 'dragging') {
            state = 'idle';
            return;
        }
        scrollerRef.value?.classList.remove('is-dragging');
        if (scrollerRef.value?.hasPointerCapture(event.pointerId)) {
            scrollerRef.value.releasePointerCapture(event.pointerId);
        }
        // The click this release makes isn't a click on whatever's under it
        // (wherever it lands, so this listens on the window).
        swallowClick = event.type === 'pointerup';
        window.setTimeout(() => {
            swallowClick = false;
        }, 0);
        const first = samples[0]!;
        const last = samples[samples.length - 1]!;
        const span = last.t - first.t;
        // A drag that stopped before letting go doesn't fling.
        const stale = !event.timeStamp || event.timeStamp - last.t > 60;
        velocity = span > 0 && !stale ? (last.x - first.x) / span : 0;
        startGlide();
    }

    function onClickCapture(event: MouseEvent) {
        if (swallowClick) {
            event.stopPropagation();
            event.preventDefault();
            swallowClick = false;
        }
    }

    function startGlide() {
        state = 'gliding';
        lastTs = 0;
        raf = requestAnimationFrame(glide);
    }

    function glide(ts: number) {
        const elapsed = lastTs ? Math.min(64, ts - lastTs) : 16;
        lastTs = ts;
        const max = maxScroll();
        // Small steps keep the spring steady.
        let left = elapsed;
        let next = position;
        while (left > 0) {
            const dt = Math.min(8, left);
            left -= dt;
            const end = holdTarget !== null
                ? holdTarget
                : next < 0 ? 0 : next > max ? max : null;
            if (holdTarget !== null) {
                const acceleration = -holdRate * holdRate * (next - holdTarget) - 2 * holdRate * velocity;
                velocity += acceleration * dt;
            } else if (end === null) {
                velocity *= glideKeep ** dt;
            } else {
                const acceleration = -springRate * springRate * (next - end) - springDamping * velocity;
                velocity += acceleration * dt;
            }
            next += velocity * dt;
        }
        const end = holdTarget !== null
            ? holdTarget
            : next < 0 ? 0 : next > max ? max : null;
        const settled = Math.abs(velocity) < restSpeed
            && (end === null ? true : Math.abs(next - end) < 0.5);
        if (settled) {
            apply(holdTarget !== null ? holdTarget : Math.max(0, Math.min(max, next)));
            velocity = 0;
            state = 'idle';
            raf = 0;
            return;
        }
        apply(next);
        raf = requestAnimationFrame(glide);
    }

    onMounted(() => {
        const scroller = scrollerRef.value;
        if (!scroller) {
            return;
        }
        position = scroller.scrollLeft;
        scroller.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('click', onClickCapture, true);
    });

    onBeforeUnmount(() => {
        stopGlide();
        unfollow();
        window.removeEventListener('click', onClickCapture, true);
        scrollerRef.value?.removeEventListener('pointerdown', onPointerDown);
    });

    /**
     * Ease to a spot and stay there, even past the ends (e.g. to make room
     * for something shown beside the scene); null lets go, and anything past
     * an end springs back. Ignored mid-drag.
     */
    function holdAt(target: number | null) {
        if (state === 'pressed' || state === 'dragging') {
            return;
        }
        if (target === null) {
            if (holdTarget === null) {
                return;
            }
            holdTarget = null;
        } else {
            holdTarget = target;
        }
        if (!raf) {
            startGlide();
        }
    }

    return {
        onScroll,
        holdAt,
        /** Where the scene is scrolled to now (including any stretch or hold). */
        position: () => position,
    };
}
