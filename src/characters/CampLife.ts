import {
    backdropFireScale,
    fireBaseFromBottomPx,
    fireParallax,
    fireRingHalfWidth,
    fireRingRowsUp,
    fireSheetFootRows,
} from '../forest/backdropFire.js';
import { getParallaxScroll, onParallaxScroll } from '../forest/parallaxScroll.js';
import { timeScale } from '../forest/timeScale.js';
import type { CharacterStage } from './CharacterStage.js';
import type { CharacterActivity, Placement } from './types.js';

/**
 * Life around the thread view's campfire.
 *
 * Idle goblins start huddled round the fire (on its left; the right is where
 * the sleepers lie in a heap). A double-click sends them running back to
 * their usual spots in the row; after a minute without any mouse or keyboard
 * activity they creep back towards the fire, a few steps at a time.
 * Goblins with work on stay in their usual spots.
 */

// How long without any activity before the goblins creep back (ms).
export const creepAfterMs = 60_000;

const runSpeed = 300;
const walkSpeed = 80;
const creepSpeed = 26;
// Creeping: a few steps, then a wary pause.
const creepStepMs = 1300;
const creepPauseMs: [number, number] = [700, 1700];
// Huddled goblins are further back than the row: a little smaller.
const huddleScale = 0.84;
const spotsPerRing = 6;
// Around the fire, degrees: 180 is its left, 90 in front of it, 270 behind.
const ringAngles = [180, 150, 210, 126, 236, 258];

type Mode = 'huddled' | 'home' | 'moving';
type Goal = 'huddle' | 'home';

type Walker = {
    id: string;
    at: Placement;
    goal: Goal;
    mode: Mode;
    speed: number;
    motion: 'walk' | 'run';
    /** Creeping: when this goblin next moves, or stops to look around. */
    creep?: { moving: boolean; until: number };
    facing: 1 | -1;
    /** Called away from the fire (clicked): stays at its spot until then + a quiet minute. */
    calledAt?: number;
};

export type Fire = { x: number; feetY: number; halfWidth: number };

/**
 * The backdrop fire's stone ring, in a stage's pixels: x at its middle, the
 * y of its middle row, and how far it reaches either side.
 */
export function fireInStage(root: HTMLElement): Fire | null {
    const shell = root.closest('.app-shell');
    if (!(shell instanceof HTMLElement)) {
        return null;
    }
    const s = shell.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    const scale = backdropFireScale(s.height);
    const frameBottom = s.bottom - (fireBaseFromBottomPx - fireSheetFootRows * scale);
    return {
        x: s.left + s.width / 2 - getParallaxScroll() * fireParallax - r.left,
        feetY: frameBottom - fireRingRowsUp * scale - r.top,
        halfWidth: fireRingHalfWidth * scale,
    };
}

// Where the nearest goblins' cells start, from the fire ring's edge (their
// cells are wider than they are, so this tucks them just outside the ring).
const fanGapPx = -50;

/**
 * Where a row of goblins fans out from (CharacterStage.setFanFrom): the fire,
 * where it sits with the scene unscrolled (it drifts a little with the
 * parallax as the scene scrolls), clear of the huddle round it.
 */
export function fanFromFire(root: HTMLElement): { x: number; gap: number } | null {
    const fire = fireInStage(root);
    if (!fire) {
        return null;
    }
    return {
        x: fire.x - (1 - fireParallax) * getParallaxScroll(),
        gap: fire.halfWidth + fanGapPx,
    };
}

export class CampLife {

    private stage: CharacterStage;
    private walkers = new Map<string, Walker>();
    /** Idle goblins, in row order (their huddle spots follow it). */
    private idle: string[] = [];
    private sleepHeapId: string | null = null;
    /** Picked up by the scruff (GoblinGrab): left be until put down. */
    private held = new Set<string>();
    /** Gathered round the fire, or scattered back to the row. */
    private gathered = true;
    /**
     * Whether there's a fire to sit by. A horde gathers round its banner
     * instead (same spots), where nobody toasts marshmallows.
     */
    private hasFire = true;
    private started = false;
    private gathers: boolean;
    private lastActivity = performance.now();
    private raf = 0;
    private lastTs = 0;
    private timer: number;
    private unsubscribeScroll: () => void;
    private onActivity = () => {
        this.lastActivity = performance.now();
    };

    /**
     * `gather: false`: nobody huddles at the fire (the open threads view);
     * it only walks goblins home that were picked up and put down elsewhere.
     */
    constructor(stage: CharacterStage, options: { gather?: boolean } = {}) {
        this.stage = stage;
        this.gathers = options.gather !== false;
        this.unsubscribeScroll = onParallaxScroll(() => this.reflow());
        for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) {
            window.addEventListener(type, this.onActivity, { capture: true, passive: true });
        }
        this.timer = window.setInterval(() => this.checkIdle(), 1000);
    }

    /** A real fire (a campfire), or a horde's banner in its place. */
    setHasFire(hasFire: boolean) {
        this.hasFire = hasFire;
        for (const walker of this.walkers.values()) {
            this.stage.setFlag(walker.id, 'is-by-fire', hasFire && walker.mode === 'huddled');
        }
    }

    destroy() {
        cancelAnimationFrame(this.raf);
        window.clearInterval(this.timer);
        this.unsubscribeScroll();
        for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) {
            window.removeEventListener(type, this.onActivity, { capture: true });
        }
        this.walkers.clear();
    }

    /**
     * The goblins on stage now (after the stage was given its characters) and
     * the sleeping heap, if any. The first call huddles the idle ones at once.
     */
    setGoblins(goblins: Array<{ id: string; activity: CharacterActivity }>, sleepHeapId: string | null) {
        this.sleepHeapId = sleepHeapId;
        const present = new Set(goblins.map((goblin) => goblin.id));
        for (const id of this.walkers.keys()) {
            if (!present.has(id)) {
                this.walkers.delete(id);
            }
        }
        for (const id of this.held) {
            if (!present.has(id)) {
                this.held.delete(id);
            }
        }
        this.idle = this.gathers
            ? goblins.filter((goblin) => goblin.activity === 'idle').map((goblin) => goblin.id)
            : [];
        const idle = new Set(this.idle);
        const first = !this.started;
        this.started = true;
        for (const goblin of goblins) {
            const walker = this.walkers.get(goblin.id);
            if (this.held.has(goblin.id)) {
                continue;
            }
            if (!idle.has(goblin.id)) {
                // Work to do: back to its usual spot (at a run if it was away;
                // one already walking home, put down, carries on as it was).
                if (walker && walker.mode !== 'home' && !(walker.mode === 'moving' && walker.goal === 'home')) {
                    this.send(walker, 'home', 'run', runSpeed);
                }
                continue;
            }
            if (!walker) {
                const home = this.stage.homeOf(goblin.id);
                if (!home) {
                    continue;
                }
                const fresh: Walker = {
                    id: goblin.id,
                    at: { ...home },
                    goal: 'home',
                    mode: 'home',
                    speed: walkSpeed,
                    motion: 'walk',
                    facing: 1,
                };
                this.walkers.set(goblin.id, fresh);
                if (this.gathered) {
                    if (first) {
                        // Arriving in the view: already sat round the fire.
                        fresh.goal = 'huddle';
                        fresh.mode = 'huddled';
                    } else {
                        // Just stopped working: wander over to the others.
                        this.send(fresh, 'huddle', 'walk', walkSpeed);
                    }
                }
                continue;
            }
            if (this.gathered && walker.goal !== 'huddle' && walker.calledAt === undefined) {
                this.send(walker, 'huddle', 'walk', walkSpeed);
            }
        }
        this.reflow();
    }

    /** The double-click: everyone back to their spots, now. */
    scatter() {
        this.lastActivity = performance.now();
        this.gathered = false;
        for (const walker of this.walkers.values()) {
            if (this.held.has(walker.id)) {
                continue;
            }
            if (walker.goal !== 'home' || walker.mode !== 'home') {
                this.send(walker, 'home', 'run', runSpeed);
            }
        }
    }

    /** Picked up (GoblinGrab): leave it be, wherever it's carried, until it's put down. */
    hold(id: string) {
        this.held.add(id);
        const walker = this.walkers.get(id);
        if (walker) {
            walker.creep = undefined;
        }
    }

    /**
     * Put down with its feet at `at` (dropped, and landed): it walks back to
     * where it was, or was going: its spot in the row, or the fire.
     */
    putDown(id: string, at: Placement) {
        this.held.delete(id);
        let walker = this.walkers.get(id);
        if (!walker) {
            // A goblin with work on: back to its spot in the row.
            walker = { id, at, goal: 'home', mode: 'moving', speed: walkSpeed, motion: 'walk', facing: 1 };
            this.walkers.set(id, walker);
        }
        walker.at = { ...at };
        // Moving already, so it sets off from here rather than its spot.
        walker.mode = 'moving';
        this.send(walker, walker.goal, 'walk', walkSpeed);
    }

    /** Whether a goblin is at (or heading to) the fire. */
    atFire(id: string): boolean {
        return this.walkers.get(id)?.goal === 'huddle';
    }

    /**
     * Clicked while at the fire: run back to its spot in the row, and stay
     * there until things have been quiet for a minute (then creep back).
     */
    callHome(id: string) {
        const walker = this.walkers.get(id);
        if (!walker || walker.goal !== 'huddle') {
            return;
        }
        walker.calledAt = performance.now();
        this.send(walker, 'home', 'run', runSpeed);
    }

    /** Snap everyone standing still to where they belong (after a scroll or resize). */
    reflow() {
        const fire = this.fire();
        for (const walker of this.walkers.values()) {
            if (this.held.has(walker.id)) {
                continue;
            }
            if (walker.mode === 'huddled' && fire) {
                walker.at = this.huddleSpot(walker.id, fire);
                walker.facing = walker.at.x < fire.x ? 1 : -1;
                this.show(walker, null);
            } else if (walker.mode === 'home') {
                const home = this.stage.homeOf(walker.id);
                if (home) {
                    walker.at = home;
                }
                this.show(walker, null);
            }
        }
        if (this.sleepHeapId && fire) {
            this.stage.setPlacement(this.sleepHeapId, {
                x: fire.x + fire.halfWidth + 84,
                feetY: fire.feetY + 4,
                scale: 1,
            });
        }
    }

    private checkIdle() {
        const now = performance.now();
        // Called away from the fire: once it's been quiet a minute since, creep back.
        if (this.gathered) {
            for (const id of this.idle) {
                const walker = this.walkers.get(id);
                if (
                    walker
                    && !this.held.has(id)
                    && walker.calledAt !== undefined
                    && walker.mode === 'home'
                    && now - Math.max(walker.calledAt, this.lastActivity) >= creepAfterMs
                ) {
                    walker.calledAt = undefined;
                    this.send(walker, 'huddle', 'walk', creepSpeed);
                    walker.creep = { moving: false, until: now + Math.random() * 3500 };
                }
            }
            return;
        }
        if (now - this.lastActivity < creepAfterMs) {
            return;
        }
        const busy = this.held.size > 0 || [...this.walkers.values()].some((walker) => walker.mode === 'moving');
        if (busy) {
            return;
        }
        // Quiet for a minute: creep back towards the fire, each in their own time.
        this.gathered = true;
        for (const id of this.idle) {
            const walker = this.walkers.get(id);
            if (!walker) {
                continue;
            }
            walker.calledAt = undefined;
            this.send(walker, 'huddle', 'walk', creepSpeed);
            walker.creep = { moving: false, until: now + Math.random() * 3500 };
        }
    }

    private send(walker: Walker, goal: Goal, motion: 'walk' | 'run', speed: number) {
        if (walker.mode === 'home') {
            // Leaving its spot in the row: start from exactly where it stands.
            walker.at = this.stage.homeOf(walker.id) ?? walker.at;
        }
        walker.goal = goal;
        walker.mode = 'moving';
        walker.motion = motion;
        walker.speed = speed;
        walker.creep = undefined;
        this.stage.setFlag(walker.id, 'is-huddled', false);
        this.stage.setFlag(walker.id, 'is-by-fire', false);
        this.wake();
    }

    private wake() {
        if (!this.raf) {
            this.raf = requestAnimationFrame((ts) => this.step(ts));
        }
    }

    private step(ts: number) {
        this.raf = 0;
        const dt = this.lastTs ? (Math.min(64, ts - this.lastTs) / 1000) * timeScale() : 0;
        this.lastTs = ts;
        const fire = this.fire();
        let anyMoving = false;
        for (const walker of this.walkers.values()) {
            if (walker.mode !== 'moving' || this.held.has(walker.id)) {
                continue;
            }
            anyMoving = true;
            const target = walker.goal === 'huddle'
                ? (fire ? this.huddleSpot(walker.id, fire) : null)
                : this.stage.homeOf(walker.id);
            if (!target) {
                continue;
            }
            if (walker.creep) {
                // Creep: a few steps, then stop and look about.
                if (ts >= walker.creep.until) {
                    walker.creep.moving = !walker.creep.moving;
                    walker.creep.until = ts + (walker.creep.moving
                        ? creepStepMs * (0.7 + Math.random() * 0.6)
                        : creepPauseMs[0] + Math.random() * (creepPauseMs[1] - creepPauseMs[0]));
                }
                if (!walker.creep.moving) {
                    if (fire) {
                        walker.facing = walker.at.x < fire.x ? 1 : -1;
                    }
                    this.show(walker, null);
                    continue;
                }
            }
            const dx = target.x - walker.at.x;
            const dy = target.feetY - walker.at.feetY;
            const distance = Math.hypot(dx, dy);
            const travel = walker.speed * dt;
            if (distance <= Math.max(1, travel)) {
                this.arrive(walker, target, fire);
                continue;
            }
            const part = travel / distance;
            walker.at = {
                x: walker.at.x + dx * part,
                feetY: walker.at.feetY + dy * part,
                scale: walker.at.scale + (target.scale - walker.at.scale) * part,
            };
            if (Math.abs(dx) > 0.5) {
                walker.facing = dx > 0 ? 1 : -1;
            }
            this.show(walker, walker.motion);
        }
        if (anyMoving) {
            this.wake();
        } else {
            // Everyone's still: the next walk starts its clock afresh.
            this.lastTs = 0;
        }
    }

    private arrive(walker: Walker, target: Placement, fire: Fire | null) {
        walker.at = { ...target };
        walker.creep = undefined;
        if (walker.goal === 'huddle') {
            walker.mode = 'huddled';
            walker.facing = fire && walker.at.x > fire.x ? -1 : 1;
        } else {
            walker.mode = 'home';
            walker.facing = 1;
        }
        this.show(walker, null);
    }

    /** Put a goblin where it is, in the right pose. */
    private show(walker: Walker, motion: 'walk' | 'run' | null) {
        const home = walker.mode === 'home';
        this.stage.setPlacement(walker.id, home ? null : walker.at);
        this.stage.signal(walker.id, { motion, facing: walker.facing });
        this.stage.setFlag(walker.id, 'is-moving', Boolean(motion));
        this.stage.setFlag(walker.id, 'is-huddled', walker.mode === 'huddled' || (walker.mode === 'moving' && walker.goal === 'huddle'));
        // Sat at the fire (not on the way): pastimes that need the fire, like
        // toasting marshmallows, can happen. Never round a horde's banner.
        this.stage.setFlag(walker.id, 'is-by-fire', this.hasFire && walker.mode === 'huddled');
    }

    /** Where this goblin sits round the fire. */
    private huddleSpot(id: string, fire: Fire): Placement {
        const index = Math.max(0, this.idle.indexOf(id));
        const ring = Math.floor(index / spotsPerRing);
        const angle = (ringAngles[index % spotsPerRing]! + ring * 9) * (Math.PI / 180);
        const rx = fire.halfWidth + 44 + ring * 52;
        const ry = 34 + ring * 16;
        const front = Math.sin(angle);
        return {
            x: fire.x + Math.cos(angle) * rx,
            feetY: fire.feetY + front * ry,
            // Nearer the front looks a touch bigger.
            scale: huddleScale + front * 0.06 - ring * 0.03,
        };
    }

    private fire(): Fire | null {
        return fireInStage(this.stage.element);
    }

}
