import type { SpriteClip } from '../../assets/campfire/CampfireSheet.js';
import {
    goblinIdleClipIds,
    goblinWorkClipIds,
    goblinSheet,
    type GoblinClipId,
    type GoblinIdleClipId,
    type GoblinWorkClipId,
} from '../../assets/goblin-scout/GoblinSheet.js';
import {
    loadGoblinTunics,
    pickGoblinTunic,
} from '../../assets/goblin-scout/GoblinTunics.js';
import { threadNeedsWave } from '../WaveAck.js';
import { goblinFrame } from '../../audio/play.js';
import { pickUnlocked } from '../../progress/level.js';
import { addSleepingBag, syncSleepingBag } from '../sleepingBag.js';
import type { CampfireMember, ThreadCounts } from '../types.js';

/**
 * A workspace's goblins standing about in its scene (round a campfire, or
 * under a band's banner): one per member thread, each animated by its own
 * thread's activity, the same way as in the thread view.
 *
 * Like the thread view, a goblin only waves when its thread has just finished
 * work (active -> idle) and hasn't been opened since (see WaveAck).
 */

// Goblin frames are 64×64 with feet on y=40, centred on x=32.
const goblinFootX = 32;
const goblinFootY = 40;

/** Where a goblin stands, in scene art pixels. */
export type GoblinSpot = {
    footX: number;
    footY: number;
    facesLeft: boolean;
    zIndex: number;
};

type GoblinSlot = {
    member: CampfireMember;
    el: HTMLElement;
    bag: HTMLElement;
    clipId: GoblinClipId;
    clip: SpriteClip;
    frameIndex: number;
    direction: number;
    elapsed: number;
    // Working goblins switch jobs and idle ones pastimes; this counts down to the next.
    switchLeft: number;
};

// Pastimes that need a fire to do them by.
const firePastimes: ReadonlySet<GoblinIdleClipId> = new Set(['marshmallow']);

// Only the pastimes and jobs unlocked so far (src/progress/level.ts), and no
// marshmallows without a fire.
function randomPastime(fire: boolean, previous?: GoblinClipId): GoblinIdleClipId {
    return pickUnlocked(fire ? goblinIdleClipIds : goblinIdleClipIds.filter((id) => !firePastimes.has(id)), previous);
}

function randomWork(previous?: GoblinClipId): GoblinWorkClipId {
    return pickUnlocked(goblinWorkClipIds, previous);
}

// Same job lengths as the thread view (GoblinScoutPresenter).
function workDuration() {
    return 6000 + Math.random() * 8000;
}

function pastimeDuration() {
    return 10000 + Math.random() * 14000;
}

function goblinClipFor(member: CampfireMember, fire: boolean): GoblinClipId {
    if (member.activity === 'sleeping') {
        return 'sleeping';
    }
    if (member.activity === 'dead') {
        return 'dead';
    }
    if (member.activity === 'active') {
        return randomWork();
    }
    if (member.activity === 'thinking') {
        return 'fidget';
    }
    return threadNeedsWave(member.id) ? 'wave' : randomPastime(fire);
}

function membersKey(members: CampfireMember[]): string {
    return members.map((member) => `${member.id}:${member.activity}`).join('|');
}

export type CampGoblins = {
    /** Stand these members on the spots, in order (extra members are left out). */
    sync: (members: CampfireMember[]) => void;
    /** Advance every goblin's animation; `pace` above 1 makes them livelier. */
    tick: (delta: number, pace: number) => void;
    clear: () => void;
};

export function createCampGoblins(
    sceneEl: HTMLElement,
    spots: GoblinSpot[],
    className: string,
    /** fire: false for a scene with no fire to sit by (a horde's banner). */
    { fire = true }: { fire?: boolean } = {},
): CampGoblins {
    let goblins: GoblinSlot[] = [];
    let currentKey = '';
    let tunicUrls: Record<string, string> | null = null;

    void loadGoblinTunics().then((urls) => {
        tunicUrls = urls;
        for (const slot of goblins) {
            slot.el.style.backgroundImage = `url(${urls[pickGoblinTunic(slot.member.id)]})`;
        }
    });

    function applyFrame(slot: GoblinSlot) {
        const frame = slot.clip.frames[slot.frameIndex];
        if (frame) {
            slot.el.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
        }
    }

    function setClip(slot: GoblinSlot, clipId: GoblinClipId) {
        slot.clipId = clipId;
        slot.clip = goblinSheet.clips[clipId];
        slot.frameIndex = clipId === 'dead' ? slot.clip.frames.length - 1 : 0;
        slot.direction = 1;
        slot.elapsed = 0;
        applyFrame(slot);
        goblinFrame(clipId, slot.frameIndex, slot.el);
    }

    function clear() {
        for (const slot of goblins) {
            slot.el.remove();
        }
        goblins = [];
        currentKey = '';
    }

    function sync(members: CampfireMember[]) {
        const key = membersKey(members);
        if (key === currentKey) {
            return;
        }
        clear();
        currentKey = key;
        for (const [index, member] of members.slice(0, spots.length).entries()) {
            const spot = spots[index]!;
            const el = document.createElement('div');
            el.className = className;
            el.style.left = `${spot.footX - goblinFootX}px`;
            el.style.top = `${spot.footY - goblinFootY}px`;
            el.style.zIndex = String(spot.zIndex);
            el.style.backgroundImage = `url(${tunicUrls?.[pickGoblinTunic(member.id)] ?? goblinSheet.url})`;
            el.style.backgroundSize = `${goblinSheet.width}px ${goblinSheet.height}px`;
            el.classList.toggle('faces-left', spot.facesLeft);
            sceneEl.appendChild(el);
            const slot: GoblinSlot = {
                member,
                el,
                bag: addSleepingBag(el),
                clipId: 'idle',
                clip: goblinSheet.clips.idle,
                frameIndex: 0,
                direction: 1,
                elapsed: Math.random() * 200,
                switchLeft: member.activity === 'active' ? workDuration() : pastimeDuration(),
            };
            setClip(slot, goblinClipFor(member, fire));
            goblins.push(slot);
        }
    }

    function tickGoblin(slot: GoblinSlot, delta: number, pace: number) {
        syncSleepingBag(slot.bag, slot.clipId === 'sleeping');
        if (slot.clipId === 'dead') {
            return;
        }
        if (slot.member.activity === 'active') {
            slot.switchLeft -= delta;
            if (slot.switchLeft <= 0) {
                slot.switchLeft = workDuration();
                setClip(slot, randomWork(slot.clipId));
                return;
            }
        }
        if (slot.member.activity === 'idle') {
            // Wave while the finished thread is waiting to be looked at, then go back to idling.
            const waving = threadNeedsWave(slot.member.id);
            if (waving !== (slot.clipId === 'wave')) {
                setClip(slot, waving ? 'wave' : randomPastime(fire));
                return;
            }
            if (!waving) {
                slot.switchLeft -= delta;
                if (slot.switchLeft <= 0) {
                    slot.switchLeft = pastimeDuration();
                    setClip(slot, randomPastime(fire, slot.clipId));
                    return;
                }
            }
        }
        const frame = slot.clip.frames[slot.frameIndex];
        if (!frame) {
            return;
        }
        slot.elapsed += delta * pace;
        if (slot.elapsed < frame.duration) {
            return;
        }
        slot.elapsed = 0;
        const length = slot.clip.frames.length;
        if (slot.clipId === 'wave') {
            const next = slot.frameIndex + slot.direction;
            if (next >= length || next < 0) {
                slot.direction *= -1;
            }
            slot.frameIndex = Math.max(0, Math.min(length - 1, slot.frameIndex + slot.direction));
        } else {
            slot.frameIndex = (slot.frameIndex + 1) % length;
        }
        applyFrame(slot);
        goblinFrame(slot.clipId, slot.frameIndex, slot.el);
    }

    return {
        sync,
        tick(delta, pace) {
            for (const slot of goblins) {
                tickGoblin(slot, delta, pace);
            }
        },
        clear,
    };
}

const countKinds: Array<{ key: keyof ThreadCounts; label: string }> = [
    { key: 'active', label: 'active' },
    { key: 'thinking', label: 'think' },
    { key: 'idle', label: 'idle' },
    { key: 'sleeping', label: 'sleep' },
    { key: 'dead', label: 'dead' },
];

/** The chips under a camp: how many of its threads are doing what. */
export function paintThreadCounts(countsEl: HTMLElement | null, counts?: ThreadCounts) {
    if (!countsEl) {
        return;
    }
    countsEl.replaceChildren();
    let shown = 0;
    for (const kind of countKinds) {
        const value = counts?.[kind.key] ?? 0;
        if (value <= 0) {
            continue;
        }
        const chip = document.createElement('span');
        chip.className = `cube-count is-${kind.key}`;
        chip.textContent = `${value} ${kind.label}`;
        countsEl.appendChild(chip);
        shown += 1;
    }
    countsEl.hidden = shown === 0;
}
