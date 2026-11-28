import {
    campfireModeForCounts,
    campfireSheet,
    type CampfireClipId,
    type SpriteClip,
    type SpriteFrame,
} from '../../assets/campfire/CampfireSheet.js';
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
import { pickUnlocked } from '../../progress/level.js';
import { addSleepingBag, syncSleepingBag } from '../sleepingBag.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type {
    CampfireMember,
    CharacterActivity,
    PresenterSignals,
    ThreadCounts,
} from '../types.js';

/**
 * Campfire for workspace-less Claude threads. The whole scene is drawn in
 * pixel "art space" (sceneWidth × sceneHeight) and scaled up like the huts.
 *
 *   roaring  – any thread active / thinking (big fire, bright glow; working
 *              goblins get on with a job, as in the thread view)
 *   small    – threads idle (low flames, goblins hang about)
 *
 * Like the thread view, a goblin only waves when its thread has just finished
 * work (active -> idle) and hasn't been opened since (see WaveAck).
 *   smoking  – threads sleeping (embers + smoke, goblins asleep)
 *   charcoal – only dead threads (cold logs, skeletons)
 */

const sceneWidth = 112;
const sceneHeight = 68;
const groundY = 58;
// Goblin frames are 64×64 with feet on y=40, centred on x=32.
const goblinFootX = 32;
const goblinFootY = 40;

// Seats around the fire in fill order: [feet x, depth offset, faces left].
// Negative depth sits behind the fire.
const seats: Array<[number, number, boolean]> = [
    [28, 0, false],
    [84, 0, true],
    [42, -7, false],
    [70, -7, true],
    [100, -3, true],
];

type FireMode = CampfireClipId;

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

const countKinds: Array<{ key: keyof ThreadCounts; label: string }> = [
    { key: 'active', label: 'active' },
    { key: 'thinking', label: 'think' },
    { key: 'idle', label: 'idle' },
    { key: 'sleeping', label: 'sleep' },
    { key: 'dead', label: 'dead' },
];

function paintCounts(countsEl: HTMLElement | null, counts?: ThreadCounts) {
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

// Only the pastimes and jobs unlocked so far (src/progress/level.ts).
function randomPastime(previous?: GoblinClipId): GoblinIdleClipId {
    return pickUnlocked(goblinIdleClipIds, previous);
}

function randomWork(previous?: GoblinClipId): GoblinWorkClipId {
    return pickUnlocked(goblinWorkClipIds, previous);
}

// Same job lengths as the thread view (GoblinScoutPresenter).
function workDuration() {
    return 6000 + Math.random() * 8000;
}

function goblinClipFor(member: CampfireMember): GoblinClipId {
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
    return threadNeedsWave(member.id) ? 'wave' : randomPastime();
}

function pastimeDuration() {
    return 10000 + Math.random() * 14000;
}

function membersKey(members: CampfireMember[]): string {
    return members.map((member) => `${member.id}:${member.activity}`).join('|');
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
    let goblins: GoblinSlot[] = [];
    let currentMembersKey = '';
    let tunicUrls: Record<string, string> | null = null;
    let raf = 0;
    let lastTs = 0;

    function applyFireFrame(frame: SpriteFrame | undefined) {
        if (fireEl && frame) {
            fireEl.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
        }
    }

    function applyGoblinFrame(slot: GoblinSlot) {
        const frame = slot.clip.frames[slot.frameIndex];
        if (frame) {
            slot.el.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
        }
    }

    function setGoblinClip(slot: GoblinSlot, clipId: GoblinClipId) {
        slot.clipId = clipId;
        slot.clip = goblinSheet.clips[clipId];
        slot.frameIndex = clipId === 'dead' ? slot.clip.frames.length - 1 : 0;
        slot.direction = 1;
        slot.elapsed = 0;
        applyGoblinFrame(slot);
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

    function syncGoblins(members: CampfireMember[]) {
        const key = membersKey(members);
        if (key === currentMembersKey || !sceneEl) {
            return;
        }
        currentMembersKey = key;
        for (const slot of goblins) {
            slot.el.remove();
        }
        goblins = [];
        for (const [index, member] of members.slice(0, seats.length).entries()) {
            const [footX, depth, facesLeft] = seats[index]!;
            const el = document.createElement('div');
            el.className = 'campfire-goblin';
            el.style.left = `${footX - goblinFootX}px`;
            el.style.top = `${groundY + depth - goblinFootY}px`;
            el.style.zIndex = depth < 0 ? '1' : '3';
            el.style.backgroundImage = `url(${tunicUrls?.[pickGoblinTunic(member.id)] ?? goblinSheet.url})`;
            el.style.backgroundSize = `${goblinSheet.width}px ${goblinSheet.height}px`;
            el.classList.toggle('faces-left', facesLeft);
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
            setGoblinClip(slot, goblinClipFor(member));
            goblins.push(slot);
        }
    }

    function tickGoblin(slot: GoblinSlot, delta: number) {
        syncSleepingBag(slot.bag, slot.clipId === 'sleeping');
        if (slot.clipId === 'dead') {
            return;
        }
        if (slot.member.activity === 'active') {
            slot.switchLeft -= delta;
            if (slot.switchLeft <= 0) {
                slot.switchLeft = workDuration();
                setGoblinClip(slot, randomWork(slot.clipId));
                return;
            }
        }
        if (slot.member.activity === 'idle') {
            // Wave while the finished thread is waiting to be looked at, then go back to idling.
            const waving = threadNeedsWave(slot.member.id);
            if (waving !== (slot.clipId === 'wave')) {
                setGoblinClip(slot, waving ? 'wave' : randomPastime());
                return;
            }
            if (!waving) {
                slot.switchLeft -= delta;
                if (slot.switchLeft <= 0) {
                    slot.switchLeft = pastimeDuration();
                    setGoblinClip(slot, randomPastime(slot.clipId));
                    return;
                }
            }
        }
        const frame = slot.clip.frames[slot.frameIndex];
        if (!frame) {
            return;
        }
        // Everyone is a little livelier when the fire is roaring.
        slot.elapsed += mode === 'roaring' ? delta * 1.25 : delta;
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
        applyGoblinFrame(slot);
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
        for (const slot of goblins) {
            tickGoblin(slot, delta);
        }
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
            void loadGoblinTunics().then((urls) => {
                tunicUrls = urls;
                for (const slot of goblins) {
                    slot.el.style.backgroundImage = `url(${urls[pickGoblinTunic(slot.member.id)]})`;
                }
            });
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
                paintCounts(countsEl, counts);
            }
            if ('hover' in signals) {
                hovering = Boolean(signals.hover);
            }
            root.classList.toggle('is-hover', hovering);
            root.classList.toggle('is-selected', Boolean(signals.selected));
            syncFire();
            if (signals.members) {
                syncGoblins(signals.members);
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
            goblins = [];
            currentMembersKey = '';
        },
    };
}
