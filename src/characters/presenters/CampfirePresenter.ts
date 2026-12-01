import {
    campfireModeForCounts,
    campfireSheet,
    type CampfireClipId,
    type SpriteClip,
    type SpriteFrame,
} from '../../assets/campfire/CampfireSheet.js';
import { createCampGoblins, paintThreadCounts, type CampGoblins, type GoblinSpot } from './campGoblins.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type {
    CharacterActivity,
    PresenterSignals,
    ThreadCounts,
} from '../types.js';

/**
 * A workspace's campfire, its threads as goblins round it (campGoblins). The
 * whole scene is drawn in pixel "art space" (sceneWidth × sceneHeight) and
 * scaled up like the huts.
 *
 *   roaring  – any thread active / thinking (big fire, bright glow; working
 *              goblins get on with a job, as in the thread view)
 *   small    – threads idle (low flames, goblins hang about)
 *   smoking  – threads sleeping (embers + smoke, goblins asleep)
 *   charcoal – only dead threads (cold logs, skeletons)
 */

const sceneWidth = 112;
const sceneHeight = 68;
const groundY = 58;

// Seats around the fire in fill order: [feet x, depth offset, faces left].
// Negative depth sits behind the fire.
const seats: Array<[number, number, boolean]> = [
    [28, 0, false],
    [84, 0, true],
    [42, -7, false],
    [70, -7, true],
    [100, -3, true],
];

const spots: GoblinSpot[] = seats.map(([footX, depth, facesLeft]) => ({
    footX,
    footY: groundY + depth,
    facesLeft,
    zIndex: depth < 0 ? 1 : 3,
}));

// How far a goblin's body reaches either side of its feet, and the fire
// (with its ring of stones) either side of the middle, in scene pixels.
const goblinReach = 12;
const fireReach = 20;

/**
 * How far a camp's art reaches from its middle, in screen pixels (the scene
 * is drawn 2.4× up), with this many goblins round the fire. The stage sizes
 * each camp's place in the row by it, so a quiet camp takes little room.
 */
export function campReach(goblins: number): number {
    let reach = fireReach;
    for (const [footX] of seats.slice(0, goblins)) {
        reach = Math.max(reach, Math.abs(footX - sceneWidth / 2) + goblinReach);
    }
    return reach * 2.4;
}

type FireMode = CampfireClipId;

function fireModeFor(counts: ThreadCounts | undefined, activity: CharacterActivity): FireMode {
    if (counts) {
        return campfireModeForCounts(counts);
    }
    if (activity === 'active' || activity === 'thinking') {
        return 'roaring';
    }
    if (activity === 'sleeping') {
        return 'smoking';
    }
    if (activity === 'dead') {
        return 'charcoal';
    }
    return 'small';
}

export function createCampfirePresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let sceneEl: HTMLElement | null = null;
    let fireEl: HTMLElement | null = null;
    let glowEl: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let countsEl: HTMLElement | null = null;
    let activity: CharacterActivity = 'idle';
    let counts: ThreadCounts | undefined;
    let hovering = false;
    let mode: FireMode = 'small';
    let fireClip: SpriteClip = campfireSheet.clips.small;
    let fireIndex = 0;
    let fireElapsed = 0;
    let goblins: CampGoblins | null = null;
    let raf = 0;
    let lastTs = 0;

    function applyFireFrame(frame: SpriteFrame | undefined) {
        if (fireEl && frame) {
            fireEl.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
        }
    }

    function syncFire() {
        const next = fireModeFor(counts, activity);
        if (root) {
            for (const id of Object.keys(campfireSheet.clips)) {
                root.classList.toggle(`fire-${id}`, id === next);
            }
        }
        if (next === mode && fireEl?.style.backgroundPosition) {
            return;
        }
        mode = next;
        fireClip = campfireSheet.clips[next];
        fireIndex = 0;
        fireElapsed = 0;
        applyFireFrame(fireClip.frames[0]);
    }

    function tick(ts: number) {
        raf = requestAnimationFrame(tick);
        if (!lastTs) {
            lastTs = ts;
        }
        const delta = Math.min(ts - lastTs, 250);
        lastTs = ts;
        if (fireClip.frames.length > 1) {
            fireElapsed += delta;
            const frame = fireClip.frames[fireIndex];
            if (frame && fireElapsed >= frame.duration) {
                fireElapsed = 0;
                fireIndex = (fireIndex + 1) % fireClip.frames.length;
                applyFireFrame(fireClip.frames[fireIndex]);
            }
        }
        // Everyone is a little livelier when the fire is roaring.
        goblins?.tick(delta, mode === 'roaring' ? 1.25 : 1);
    }

    return {
        mount(host, entity) {
            root = document.createElement('div');
            root.className = 'campfire-presenter';
            root.innerHTML = `
                <div class="campfire-scene" aria-hidden="true">
                    <div class="campfire-glow"></div>
                    <div class="campfire-fire"></div>
                </div>
                <div class="cube-label"></div>
                <div class="cube-counts" hidden></div>
            `;
            sceneEl = root.querySelector('.campfire-scene');
            fireEl = root.querySelector('.campfire-fire');
            glowEl = root.querySelector('.campfire-glow');
            labelEl = root.querySelector('.cube-label');
            countsEl = root.querySelector('.cube-counts');
            if (sceneEl) {
                sceneEl.style.width = `${sceneWidth}px`;
                sceneEl.style.height = `${sceneHeight}px`;
            }
            if (fireEl) {
                fireEl.style.width = `${campfireSheet.frameWidth}px`;
                fireEl.style.height = `${campfireSheet.frameHeight}px`;
                fireEl.style.left = `${(sceneWidth - campfireSheet.frameWidth) / 2}px`;
                // Log pile bottom (frame row 51) lines up with the goblins' feet.
                fireEl.style.top = `${groundY - 54}px`;
                fireEl.style.backgroundImage = `url(${campfireSheet.url})`;
                fireEl.style.backgroundSize = `${campfireSheet.width}px ${campfireSheet.height}px`;
            }
            if (glowEl) {
                glowEl.style.left = `${sceneWidth / 2}px`;
                glowEl.style.top = `${groundY - 12}px`;
            }
            host.appendChild(root);
            activity = entity.activity ?? 'idle';
            if (sceneEl) {
                goblins = createCampGoblins(sceneEl, spots, 'campfire-goblin');
            }
            this.update({
                activity,
                threadCounts: entity.threadCounts,
                label: entity.label,
                members: entity.members ?? [],
            });
            lastTs = 0;
            raf = requestAnimationFrame(tick);
        },
        update(signals: PresenterSignals) {
            if (!root) {
                return;
            }
            if (signals.activity) {
                activity = signals.activity;
            }
            if ('label' in signals && labelEl && signals.label) {
                labelEl.textContent = signals.label;
            }
            if ('threadCounts' in signals) {
                counts = signals.threadCounts;
                paintThreadCounts(countsEl, counts);
            }
            if ('hover' in signals) {
                hovering = Boolean(signals.hover);
            }
            root.classList.toggle('is-hover', hovering);
            root.classList.toggle('is-selected', Boolean(signals.selected));
            syncFire();
            if (signals.members) {
                goblins?.sync(signals.members);
            }
        },
        unmount() {
            if (raf) {
                cancelAnimationFrame(raf);
            }
            raf = 0;
            root?.remove();
            root = null;
            sceneEl = null;
            fireEl = null;
            glowEl = null;
            labelEl = null;
            countsEl = null;
            goblins?.clear();
            goblins = null;
        },
    };
}
