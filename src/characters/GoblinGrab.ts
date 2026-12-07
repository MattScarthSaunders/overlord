import { goblinScruff, goblinSheet } from '../assets/goblin-scout/GoblinSheet.js';
import { playEffect } from '../audio/play.js';
import { goblinEh } from '../audio/sfx.js';
import { flareBackdropFire, setBackdropFireTargeted } from '../forest/backdropFire.js';
import { setTimeScale, timeScale } from '../forest/timeScale.js';
import type { CampLife, Fire } from './CampLife.js';
import type { CharacterStage } from './CharacterStage.js';
import { puffOfSmoke } from './smokePuff.js';

/**
 * Picking the thread view's goblins up by the scruff of their tunics.
 *
 * Press on a goblin and move: it's lifted by the back of its collar, the
 * gauntlet pinching it, and dangles there, swinging like a pendulum as it's
 * carried about (it lags behind when moved, swings past when stopped). Let
 * go and it drops, carrying on a little the way it was moving, lands with a
 * squat, then walks back to where it was: its spot in the row, or the fire.
 *
 * Held over the fire, an idle (or sleeping) goblin's fire is outlined in
 * red. Let go there and time slows to a crawl as it drifts down towards the
 * flames, and the thread view asks whether to kill its thread off. Burn it:
 * time runs again, it drops into the flames and is incinerated (black,
 * withered to nothing, a puff of smoke), and its thread's dead, in the
 * graveyard. Save it: time runs again and it falls to the ground unharmed and
 * walks home. A goblin at work is never offered.
 *
 * A press that doesn't move is still a click (it opens the thread); one on a
 * goblin no longer drags the scene sideways.
 */

/** What the thread view does about the fire. */
export type GrabFire = {
    /** The fire, in stage px, or null if there's none (a horde's banner). */
    fire: () => Fire | null;
    /**
     * A goblin let go over the fire: ask whether to kill its thread off (and
     * do it). `at` is where it hangs meanwhile, in window px, to ask beside
     * it. Resolves true once the thread's dead, false if saved.
     */
    offer: (id: string, at: { x: number; y: number }) => Promise<boolean>;
    /** Gone into the flames. */
    burned: (id: string) => void;
};

// How slow time runs while the fire's offer is open.
const offerTimeScale = 0.06;
// Over the fire: within this share of the ring's half-width side to side,
// and from this many half-widths above the ring down to just in front of it.
const fireReach = 0.9;
const fireAbove = 2.6;
// While asked, it drifts down no lower than this many half-widths above the ring.
const hoverAbove = 1.1;
// Saved: it falls to the ground at least this far in front of the fire's ring.
const saveClear = 30;
// Incinerated: how long it takes to wither away, and when the smoke puffs (ms).
const incinerateMs = 550;
const puffAtMs = 430;
// Going in: how far below the ring's middle it goes before it's burnt away.
const burnDepth = 6;

// How far a press moves before it picks the goblin up (px).
const liftThreshold = 6;
// Easing the goblin's scruff onto the pinch when it's first picked up (ms).
const liftEaseMs = 140;
// The swing: gravity (px/s²) over the length from scruff to the goblin's
// middle (px) sets how fast it swings; damping (per s) how soon it settles.
const swingGravity = 2200;
const swingLength = 34;
const swingDamping = 3.2;
// The furthest it swings either way (degrees).
const maxSwing = 75;
// The hand's speed is smoothed over about this long (s) before working out
// how hard it's speeding up, so a jittery mouse doesn't shake the goblin.
const handSmoothing = 0.05;
// Dropped: gravity (px/s²), the most of the hand's speed it keeps (px/s), and
// how quickly it stops swinging as it falls (per s).
const fallGravity = 2600;
const maxThrow = 1100;
const fallStraighten = 7;
// Sideways speed lost while falling (per s).
const airDrag = 1.2;
// How long it squats on landing before walking off (ms); matches the land clip.
const landMs = 260;
// Goblin frames are drawn at 2.5x; the feet stand on frame row 40.
const spriteScale = 2.5;
const feetRow = 40;

type Carry = {
    id: string;
    pointerId: number;
    facing: 1 | -1;
    /** The pinch, in stage px, now and at the last frame. */
    hand: { x: number; y: number };
    lastHand: { x: number; y: number };
    /** Where the scruff was against the pinch when it was picked up (eased away). */
    offset: { x: number; y: number };
    liftedAt: number;
    /** The hand's smoothed velocity (px/s). */
    velocity: { x: number; y: number };
    /** The swing: angle (rad, clockwise) and how fast it's changing. */
    angle: number;
    spin: number;
    lastTs: number;
    raf: number;
    /** Idle or asleep, so it can be offered to the fire (never one at work). */
    offerable: boolean;
    /** Over the fire right now. */
    overFire: boolean;
};

type Fall = {
    id: string;
    facing: 1 | -1;
    x: number;
    feetY: number;
    vx: number;
    vy: number;
    angle: number;
    ground: number;
    lastTs: number;
    raf: number;
    timer: number;
    /** Offered to the fire: waiting on the answer, or going in. */
    offer?: { fire: Fire; state: 'asking' };
};

export class GoblinGrab {

    private stage: CharacterStage;
    private camp: CampLife;
    private press: { id: string; pointerId: number; x: number; y: number } | null = null;
    private carry: Carry | null = null;
    private falls = new Map<string, Fall>();
    private swallowClick = false;
    private fire: GrabFire | null;

    constructor(stage: CharacterStage, camp: CampLife, fire: GrabFire | null = null) {
        this.stage = stage;
        this.camp = camp;
        this.fire = fire;
        stage.element.addEventListener('pointerdown', this.onPointerDown);
        window.addEventListener('click', this.onClickCapture, true);
    }

    destroy() {
        this.stage.element.removeEventListener('pointerdown', this.onPointerDown);
        window.removeEventListener('click', this.onClickCapture, true);
        this.unfollow();
        if (this.carry) {
            cancelAnimationFrame(this.carry.raf);
            this.carry = null;
        }
        for (const fall of this.falls.values()) {
            cancelAnimationFrame(fall.raf);
            window.clearTimeout(fall.timer);
        }
        this.falls.clear();
        document.documentElement.classList.remove('cursor-pinching');
        setBackdropFireTargeted(false);
        setTimeScale(1);
    }

    private onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0 || this.carry || !(event.target instanceof Element)) {
            return;
        }
        const entity = this.stage.characterAt(event.target);
        if (!entity || entity.kind !== 'thread' || this.falls.has(entity.id)) {
            return;
        }
        // A press on a goblin is the goblin's: the scene doesn't drag, and
        // no text is selected as it's carried off (a click still clicks).
        event.stopPropagation();
        event.preventDefault();
        this.press = { id: entity.id, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        window.addEventListener('pointermove', this.onPointerMove);
        window.addEventListener('pointerup', this.onPointerUp);
        window.addEventListener('pointercancel', this.onPointerUp);
        window.addEventListener('blur', this.onBlur);
    };

    private unfollow() {
        window.removeEventListener('pointermove', this.onPointerMove);
        window.removeEventListener('pointerup', this.onPointerUp);
        window.removeEventListener('pointercancel', this.onPointerUp);
        window.removeEventListener('blur', this.onBlur);
    }

    private onPointerMove = (event: PointerEvent) => {
        const press = this.press;
        if (press && event.pointerId === press.pointerId) {
            if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < liftThreshold) {
                return;
            }
            this.press = null;
            this.lift(press.id, event);
            return;
        }
        if (this.carry && event.pointerId === this.carry.pointerId) {
            this.carry.hand = this.toStage(event);
        }
    };

    private onPointerUp = (event: PointerEvent) => {
        if (this.press && event.pointerId === this.press.pointerId) {
            // Never moved: a plain click, left to the stage.
            this.press = null;
            this.unfollow();
            return;
        }
        if (!this.carry || event.pointerId !== this.carry.pointerId) {
            return;
        }
        this.unfollow();
        // The click this release makes isn't a click on the goblin.
        this.swallowClick = event.type === 'pointerup';
        window.setTimeout(() => {
            this.swallowClick = false;
        }, 0);
        this.drop();
    };

    private onBlur = () => {
        if (this.press) {
            this.press = null;
            this.unfollow();
        } else if (this.carry) {
            this.unfollow();
            this.drop();
        }
    };

    private onClickCapture = (event: MouseEvent) => {
        if (this.swallowClick) {
            event.stopPropagation();
            event.preventDefault();
            this.swallowClick = false;
        }
    };

    private toStage(event: PointerEvent): { x: number; y: number } {
        const rect = this.stage.element.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    /** The scruff's offset from the feet, in stage px (at full size). */
    private scruffFromFeet(facing: 1 | -1) {
        return {
            x: facing * (goblinScruff.x - goblinSheet.frameSize / 2) * spriteScale,
            y: (goblinScruff.y - feetRow) * spriteScale,
        };
    }

    private lift(id: string, event: PointerEvent) {
        const host = this.stage.characterElement(id);
        const sprite = host?.querySelector<HTMLElement>('.goblin-sprite');
        if (!host || !sprite) {
            this.unfollow();
            return;
        }
        const facing = this.stage.facingOf(id);
        const hand = this.toStage(event);
        // Where its scruff is now, so it's eased onto the pinch rather than jumping.
        const box = sprite.getBoundingClientRect();
        const stageBox = this.stage.element.getBoundingClientRect();
        const frame = goblinSheet.frameSize;
        const scruffX = box.left - stageBox.left + ((facing > 0 ? goblinScruff.x : frame - goblinScruff.x) / frame) * box.width;
        // Turned away from the gauntlet, which reaches in from the right: its
        // back, and the collar it's held by, towards the hand.
        const held: 1 | -1 = -1;
        const scruffY = box.top - stageBox.top + (goblinScruff.y / frame) * box.height;
        this.carry = {
            id,
            pointerId: event.pointerId,
            facing: held,
            hand,
            lastHand: hand,
            offset: { x: scruffX - hand.x, y: scruffY - hand.y },
            liftedAt: performance.now(),
            velocity: { x: 0, y: 0 },
            angle: 0,
            spin: 0,
            lastTs: 0,
            raf: 0,
            offerable: this.offerable(id),
            overFire: false,
        };
        this.camp.hold(id);
        this.stage.setFlag(id, 'is-carried', true);
        this.stage.setFlag(id, 'is-moving', false);
        this.stage.signal(id, { motion: null, facing: held, handled: { pose: 'dangle', angle: 0 } });
        document.documentElement.classList.add('cursor-pinching');
        void playEffect('goblin', goblinEh(id));
        this.carry.raf = requestAnimationFrame(this.stepCarry);
    }

    private stepCarry = (ts: number) => {
        const carry = this.carry;
        if (!carry) {
            return;
        }
        if (!this.stage.characterElement(carry.id)) {
            // Gone from the camp while held (its thread went away).
            this.carry = null;
            this.unfollow();
            document.documentElement.classList.remove('cursor-pinching');
            return;
        }
        const dt = carry.lastTs ? Math.min(0.05, (ts - carry.lastTs) / 1000) : 0;
        carry.lastTs = ts;
        if (dt > 0) {
            // The hand's velocity, smoothed, and how fast that's changing.
            const previous = { ...carry.velocity };
            const raw = { x: (carry.hand.x - carry.lastHand.x) / dt, y: (carry.hand.y - carry.lastHand.y) / dt };
            const keep = Math.exp(-dt / handSmoothing);
            carry.velocity = {
                x: previous.x * keep + raw.x * (1 - keep),
                y: previous.y * keep + raw.y * (1 - keep),
            };
            const accelX = (carry.velocity.x - previous.x) / dt;
            const accelY = (carry.velocity.y - previous.y) / dt;
            // A pendulum hung from a moving hand: gravity pulls it straight,
            // the hand speeding up leaves it behind (lifting it harder, it
            // pulls straighter), and it slowly settles.
            const pull = Math.max(200, swingGravity - accelY);
            const angular = (-pull * Math.sin(carry.angle) + accelX * Math.cos(carry.angle)) / swingLength
                - swingDamping * carry.spin;
            carry.spin += angular * dt;
            carry.angle += carry.spin * dt;
            const limit = (maxSwing * Math.PI) / 180;
            if (Math.abs(carry.angle) > limit) {
                carry.angle = Math.sign(carry.angle) * limit;
                carry.spin *= -0.3;
            }
        }
        carry.lastHand = { ...carry.hand };
        const ease = Math.max(0, 1 - (performance.now() - carry.liftedAt) / liftEaseMs);
        const scruff = this.scruffFromFeet(carry.facing);
        this.stage.setPlacement(carry.id, {
            x: carry.hand.x + carry.offset.x * ease - scruff.x,
            feetY: carry.hand.y + carry.offset.y * ease - scruff.y,
            scale: 1,
        });
        this.stage.signal(carry.id, { handled: { pose: 'dangle', angle: (carry.angle * 180) / Math.PI } });
        // Held over the fire: outlined, ready to be let go into it.
        carry.overFire = carry.offerable && this.isOverFire(carry.hand.x, carry.hand.y - scruff.y);
        setBackdropFireTargeted(carry.overFire);
        carry.raf = requestAnimationFrame(this.stepCarry);
    };

    /** Idle or asleep (never at work): its thread can go in the fire. */
    private offerable(id: string): boolean {
        const host = this.stage.characterElement(id);
        const activity = host ? this.stage.characterAt(host)?.activity : undefined;
        return Boolean(this.fire) && (activity === 'idle' || activity === 'sleeping' || activity === 'dead');
    }

    /** Whether a goblin with its feet here hangs over the flames. */
    private isOverFire(x: number, feetY: number): boolean {
        const fire = this.fire?.fire();
        if (!fire) {
            return false;
        }
        return Math.abs(x - fire.x) <= fire.halfWidth * fireReach
            && feetY <= fire.feetY + 12
            && feetY >= fire.feetY - fire.halfWidth * fireAbove;
    }

    /** Let go: it drops from where it hangs, keeping some of the hand's speed. */
    private drop() {
        const carry = this.carry;
        if (!carry) {
            return;
        }
        cancelAnimationFrame(carry.raf);
        this.carry = null;
        document.documentElement.classList.remove('cursor-pinching');
        setBackdropFireTargeted(false);
        const scruff = this.scruffFromFeet(carry.facing);
        const x = carry.hand.x - scruff.x;
        const feetY = carry.hand.y - scruff.y;
        // Down onto the ground of the row, or where it is if that's further forward.
        const home = this.stage.homeOf(carry.id);
        const clamp = (value: number) => Math.max(-maxThrow, Math.min(maxThrow, value));
        const fall: Fall = {
            id: carry.id,
            facing: carry.facing,
            x,
            feetY,
            vx: clamp(carry.velocity.x),
            vy: clamp(carry.velocity.y),
            angle: carry.angle,
            ground: Math.max(home?.feetY ?? feetY, feetY),
            lastTs: 0,
            raf: 0,
            timer: 0,
        };
        this.falls.set(carry.id, fall);
        const fire = carry.overFire ? this.fire?.fire() : null;
        if (fire) {
            void this.offerToFire(fall, fire);
        }
        fall.raf = requestAnimationFrame((ts) => this.stepFall(fall, ts));
    }

    /**
     * Let go over the fire: time slows as it drifts down towards the flames
     * while the thread view asks. Burnt, it goes in; spared, it's thrown clear.
     */
    private async offerToFire(fall: Fall, fire: Fire) {
        fall.offer = { fire, state: 'asking' };
        fall.ground = fire.feetY + burnDepth;
        setTimeScale(offerTimeScale);
        // Where it'll hang while asked (its middle), in window px.
        const stageBox = this.stage.element.getBoundingClientRect();
        const at = {
            x: stageBox.left + fire.x,
            y: stageBox.top + fire.feetY - fire.halfWidth * hoverAbove + this.scruffFromFeet(fall.facing).y,
        };
        let burn = false;
        try {
            burn = await this.fire!.offer(fall.id, at);
        } catch {
            burn = false;
        }
        setTimeScale(1);
        if (this.falls.get(fall.id) !== fall) {
            return;
        }
        if (burn) {
            // Incinerated where it is, mid-flight or not.
            cancelAnimationFrame(fall.raf);
            this.burnUp(fall);
            return;
        }
        // Saved: it drops straight down, in front of the flames, to the ground.
        fall.offer = undefined;
        fall.vx = 0;
        fall.vy = 0;
        fall.ground = Math.max(this.stage.homeOf(fall.id)?.feetY ?? 0, fire.feetY + saveClear);
    }

    private stepFall(fall: Fall, ts: number) {
        if (!this.stage.characterElement(fall.id)) {
            this.falls.delete(fall.id);
            return;
        }
        const dt = fall.lastTs ? Math.min(0.05, (ts - fall.lastTs) / 1000) * timeScale() : 0;
        fall.lastTs = ts;
        fall.vy += fallGravity * dt;
        fall.vx *= Math.exp(-airDrag * dt);
        fall.x += fall.vx * dt;
        fall.feetY += fall.vy * dt;
        fall.angle *= Math.exp(-fallStraighten * dt);
        // Kept on the stage, side to side.
        const width = this.stage.element.clientWidth;
        fall.x = Math.max(40, Math.min(width - 40, fall.x));
        const offer = fall.offer;
        if (offer?.state === 'asking') {
            // Waiting on the answer: it drifts over the middle of the fire and
            // hangs above the flames, no lower.
            const hover = offer.fire.feetY - offer.fire.halfWidth * hoverAbove;
            fall.x += (offer.fire.x - fall.x) * Math.min(1, 3 * dt);
            if (fall.feetY > hover) {
                fall.feetY = hover;
                fall.vy = Math.min(fall.vy, 0);
            }
        }
        const landed = fall.feetY >= fall.ground;
        if (landed) {
            fall.feetY = fall.ground;
        }
        this.stage.setPlacement(fall.id, { x: fall.x, feetY: fall.feetY, scale: 1 });
        if (!landed) {
            this.stage.signal(fall.id, { handled: { pose: 'fall', angle: (fall.angle * 180) / Math.PI } });
            fall.raf = requestAnimationFrame((next) => this.stepFall(fall, next));
            return;
        }
        if (landed && offer) {
            // Still being asked: it waits where it is.
            this.stage.setPlacement(fall.id, { x: fall.x, feetY: fall.feetY, scale: 1 });
            fall.raf = requestAnimationFrame((next) => this.stepFall(fall, next));
            return;
        }
        // A squat on landing, then off it walks.
        this.stage.signal(fall.id, { handled: { pose: 'land', angle: 0 } });
        fall.timer = window.setTimeout(() => {
            this.falls.delete(fall.id);
            this.stage.setFlag(fall.id, 'is-carried', false);
            this.stage.signal(fall.id, { handled: null });
            this.camp.putDown(fall.id, { x: fall.x, feetY: fall.feetY, scale: 1 });
        }, landMs);
    }

    /**
     * Burnt: incinerated where it is (black, withering away to nothing) as the
     * fire flares, carrying on along its way as it goes, and gone in a puff of
     * smoke. Its thread's dead already, so the camp may take the goblin away
     * any moment: a stand-in burns instead, and the goblin itself is hidden
     * (held) until the camp's next look shows its thread dead.
     */
    private burnUp(fall: Fall) {
        this.falls.delete(fall.id);
        flareBackdropFire();
        const host = this.stage.characterElement(fall.id);
        if (!host?.parentElement) {
            this.fire?.burned(fall.id);
            return;
        }
        const ember = host.cloneNode(true) as HTMLElement;
        ember.classList.add('is-burning');
        ember.removeAttribute('id');
        ember.style.pointerEvents = 'none';
        host.parentElement.appendChild(ember);
        this.stage.setFlag(fall.id, 'is-burnt-away', true);
        // Its slot's top sits this far below its feet.
        const topBelowFeet = parseFloat(host.style.top) - fall.feetY || 0;
        const middleAboveFeet = this.scruffFromFeet(fall.facing).y;
        let lastTs = 0;
        let puffed = false;
        const startedAt = performance.now();
        const step = (ts: number) => {
            const age = ts - startedAt;
            if (!ember.isConnected) {
                return;
            }
            if (age >= incinerateMs) {
                ember.remove();
                return;
            }
            const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) * timeScale() : 0;
            lastTs = ts;
            // On its way still, slowing as it burns away; never below the flames.
            fall.vy += fallGravity * dt * 0.5;
            fall.vx *= Math.exp(-airDrag * 3 * dt);
            fall.vy *= Math.exp(-airDrag * 3 * dt);
            fall.x += fall.vx * dt;
            fall.feetY = Math.min(fall.feetY + fall.vy * dt, fall.ground);
            ember.style.left = `${fall.x}px`;
            ember.style.top = `${fall.feetY + topBelowFeet}px`;
            if (!puffed && age >= puffAtMs) {
                puffed = true;
                puffOfSmoke(this.stage.element, fall.x, fall.feetY + middleAboveFeet);
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        window.setTimeout(() => this.fire?.burned(fall.id), incinerateMs);
    }

}
