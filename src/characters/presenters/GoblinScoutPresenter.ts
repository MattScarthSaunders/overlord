import {
    goblinIdleClipIds,
    goblinScruff,
    goblinSheet,
    goblinWorkClipIds,
    type GoblinClipId,
    type GoblinIdleClipId,
    type GoblinWorkClipId,
    type SpriteClip,
    type SpriteFrame,
} from '../../assets/goblin-scout/GoblinSheet.js';
import { goblinFrame } from '../../audio/play.js';
import {
    loadGoblinTunics,
    pickGoblinTunic,
} from '../../assets/goblin-scout/GoblinTunics.js';
import { timeScale } from '../../forest/timeScale.js';
import { pickUnlocked } from '../../progress/level.js';
import { addSleepingBag, syncSleepingBag } from '../sleepingBag.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type {
    CharacterActivity,
    PresenterSignals,
    ThreadCounts,
} from '../types.js';

const countKinds: Array<{
    key: keyof ThreadCounts;
    label: string;
}> = [
    {
        key: 'active',
        label: 'active',
    },
    {
        key: 'thinking',
        label: 'think',
    },
    {
        key: 'idle',
        label: 'idle',
    },
    {
        key: 'sleeping',
        label: 'sleep',
    },
    {
        key: 'dead',
        label: 'dead',
    },
];

function paintCounts(countsEl: HTMLElement | null, counts?: ThreadCounts) {
    if (!countsEl) {
        return;
    }
    countsEl.replaceChildren();
    if (!counts) {
        countsEl.hidden = true;
        return;
    }
    let shown = 0;
    for (const kind of countKinds) {
        const value = counts[kind.key];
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

// How long a goblin sticks at one job before switching (ms).
const WORK_MIN_MS = 6000;
const WORK_MAX_MS = 14000;

// Only the jobs and pastimes unlocked so far (src/progress/level.ts).
function pickWork(previous: GoblinWorkClipId | null): GoblinWorkClipId {
    return pickUnlocked(goblinWorkClipIds, previous);
}

function workDuration() {
    return WORK_MIN_MS + Math.random() * (WORK_MAX_MS - WORK_MIN_MS);
}

// How long an idle goblin keeps at one pastime (standing, pockets, whistling, sitting).
const PASTIME_MIN_MS = 10000;
const PASTIME_MAX_MS = 24000;

// Pastimes that need the fire: only for a goblin sat at it (CampLife's
// `is-by-fire`), never one standing in the row.
const firePastimes: ReadonlySet<GoblinIdleClipId> = new Set(['marshmallow']);

function pickPastime(previous: GoblinIdleClipId | null, byFire: boolean): GoblinIdleClipId {
    return pickUnlocked(
        byFire ? goblinIdleClipIds : goblinIdleClipIds.filter((id) => !firePastimes.has(id)),
        previous,
    );
}

function pastimeDuration() {
    return PASTIME_MIN_MS + Math.random() * (PASTIME_MAX_MS - PASTIME_MIN_MS);
}

function activityClip(
    activity: CharacterActivity,
    work: GoblinWorkClipId,
    pastime: GoblinIdleClipId,
): GoblinClipId {
    if (activity === 'active') {
        return work;
    }
    if (activity === 'thinking') {
        return 'fidget';
    }
    if (activity === 'sleeping') {
        return 'sleeping';
    }
    if (activity === 'dead') {
        return 'dead';
    }
    return pastime;
}

function clipMode(clipId: GoblinClipId): 'loop' | 'ping-pong' | 'hold-end' {
    if (clipId === 'dead') {
        return 'hold-end';
    }
    if (clipId === 'wave') {
        return 'ping-pong';
    }
    return 'loop';
}

export function createGoblinScoutPresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let spriteEl: HTMLElement | null = null;
    let bagEl: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let detailEl: HTMLElement | null = null;
    let countsEl: HTMLElement | null = null;
    let activity: CharacterActivity = 'idle';
    let hovering = false;
    let needsWave = false;
    let clip: SpriteClip = goblinSheet.clips.idle;
    let playingId: GoblinClipId | null = null;
    let mode: 'loop' | 'ping-pong' | 'hold-end' = 'loop';
    let frameIndex = 0;
    let direction = 1;
    let elapsed = 0;
    let raf = 0;
    let lastTs = 0;
    let work: GoblinWorkClipId = pickWork(null);
    let workLeft = workDuration();
    let pastime: GoblinIdleClipId = pickPastime(null, false);
    let pastimeLeft = pastimeDuration();
    let motion: 'walk' | 'run' | null = null;
    let facing: 1 | -1 = 1;
    let handled: PresenterSignals['handled'] = null;

    function currentClipId(): GoblinClipId {
        if (handled) {
            return handled.pose;
        }
        if (motion) {
            return motion;
        }
        if (needsWave && activity === 'idle') {
            return 'wave';
        }
        return activityClip(activity, work, pastime);
    }

    /**
     * Mirrored to face left (the art faces right), and swung about the
     * scruff while held. The sprite scales up from its bottom middle, so the
     * swing turns about the scruff's offset from there.
     */
    function applyTransform() {
        if (!spriteEl) {
            return;
        }
        const angle = handled?.angle ?? 0;
        if (!angle) {
            spriteEl.style.transform = facing < 0 ? 'scale(-2.5, 2.5)' : '';
            return;
        }
        const size = goblinSheet.frameSize;
        const dx = (goblinScruff.x - size / 2) * 2.5 * facing;
        const dy = (goblinScruff.y - size) * 2.5;
        spriteEl.style.transform = `translate(${dx}px, ${dy}px) rotate(${angle}deg) translate(${-dx}px, ${-dy}px) scale(${2.5 * facing}, 2.5)`;
    }

    function applyFrame(frame: SpriteFrame) {
        if (!spriteEl) {
            return;
        }
        spriteEl.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
    }

    function playClip(clipId: GoblinClipId) {
        playingId = clipId;
        clip = goblinSheet.clips[clipId];
        mode = clipMode(clipId);
        frameIndex = mode === 'hold-end' ? clip.frames.length - 1 : 0;
        direction = 1;
        elapsed = 0;
        lastTs = 0;
        const frame = clip.frames[frameIndex];
        if (frame) {
            applyFrame(frame);
            goblinFrame(clipId, frameIndex, spriteEl);
        }
    }

    function syncClip() {
        const nextId = currentClipId();
        if (nextId === playingId) {
            return;
        }
        playClip(nextId);
    }

    function tick(ts: number) {
        raf = requestAnimationFrame(tick);
        syncSleepingBag(bagEl, playingId === 'sleeping');
        if (!spriteEl || mode === 'hold-end') {
            lastTs = ts;
            return;
        }
        const frame = clip.frames[frameIndex];
        if (!frame) {
            lastTs = ts;
            return;
        }
        if (!lastTs) {
            lastTs = ts;
        }
        // Slowed with the rest of the camp (a goblin held over the fire).
        const delta = (ts - lastTs) * timeScale();
        elapsed += delta;
        lastTs = ts;
        if (activity === 'active' && !motion) {
            workLeft -= delta;
            if (workLeft <= 0) {
                work = pickWork(work);
                workLeft = workDuration();
                syncClip();
                return;
            }
        }
        if (activity === 'idle' && !motion && !needsWave) {
            pastimeLeft -= delta;
            const byFire = Boolean(root?.closest('.is-by-fire'));
            // Left the fire (called back to the row): put the marshmallow away.
            if (pastimeLeft <= 0 || (firePastimes.has(pastime) && !byFire)) {
                pastime = pickPastime(pastime, byFire);
                pastimeLeft = pastimeDuration();
                syncClip();
                return;
            }
        }
        if (elapsed < frame.duration) {
            return;
        }
        elapsed = 0;
        if (mode === 'loop') {
            frameIndex = (frameIndex + 1) % clip.frames.length;
        } else {
            const next = frameIndex + direction;
            if (next >= clip.frames.length || next < 0) {
                direction *= -1;
                frameIndex = Math.max(0, Math.min(clip.frames.length - 1, frameIndex + direction));
            } else {
                frameIndex = next;
            }
        }
        const nextFrame = clip.frames[frameIndex];
        if (nextFrame) {
            applyFrame(nextFrame);
            if (playingId) {
                goblinFrame(playingId, frameIndex, spriteEl);
            }
        }
    }

    return {
        mount(host, entity) {
            root = document.createElement('div');
            root.className = 'goblin-presenter';
            root.innerHTML = `
                <div class="goblin-sprite" aria-hidden="true"></div>
                <div class="cube-label"></div>
                <div class="cube-detail" hidden></div>
                <div class="cube-counts" hidden></div>
            `;
            spriteEl = root.querySelector('.goblin-sprite');
            labelEl = root.querySelector('.cube-label');
            detailEl = root.querySelector('.cube-detail');
            countsEl = root.querySelector('.cube-counts');
            if (spriteEl) {
                bagEl = addSleepingBag(spriteEl);
                spriteEl.style.backgroundImage = `url(${goblinSheet.url})`;
                spriteEl.style.backgroundSize = `${goblinSheet.width}px ${goblinSheet.height}px`;
                const tunic = pickGoblinTunic(entity.id);
                void loadGoblinTunics().then((urls) => {
                    if (!spriteEl) {
                        return;
                    }
                    spriteEl.style.backgroundImage = `url(${urls[tunic]})`;
                });
            }
            if (labelEl) {
                labelEl.textContent = entity.label;
            }
            if (detailEl) {
                const detail = entity.detail?.trim();
                detailEl.hidden = !detail;
                detailEl.textContent = detail ?? '';
            }
            host.appendChild(root);
            activity = entity.activity ?? 'idle';
            this.update({
                activity,
                threadCounts: entity.threadCounts,
            });
            lastTs = 0;
            raf = requestAnimationFrame(tick);
        },
        update(signals: PresenterSignals) {
            if (!root) {
                return;
            }
            if ('needsWave' in signals) {
                needsWave = Boolean(signals.needsWave);
            }
            if (signals.activity) {
                activity = signals.activity;
            }
            if ('threadCounts' in signals) {
                paintCounts(countsEl, signals.threadCounts);
            }
            if ('hover' in signals) {
                hovering = Boolean(signals.hover);
            }
            if ('motion' in signals) {
                motion = signals.motion ?? null;
            }
            if ('handled' in signals) {
                handled = signals.handled ?? null;
            }
            if (signals.facing) {
                facing = signals.facing;
            }
            applyTransform();
            root.classList.toggle('is-hover', hovering);
            root.classList.toggle('is-selected', Boolean(signals.selected));
            root.classList.remove(
                'pose-idle',
                'pose-thinking',
                'pose-active',
                'pose-sleeping',
                'pose-dead',
            );
            root.classList.add(`pose-${activity}`);
            syncClip();
        },
        unmount() {
            if (raf) {
                cancelAnimationFrame(raf);
            }
            raf = 0;
            root?.remove();
            root = null;
            spriteEl = null;
            bagEl = null;
            labelEl = null;
            detailEl = null;
            countsEl = null;
        },
    };
}
