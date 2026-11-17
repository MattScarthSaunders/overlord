import {
    hutSheet,
    type HutClipId,
    type SpriteClip,
    type SpriteFrame,
} from '../../assets/hut/HutSheet.js';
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

function activityClip(activity: CharacterActivity): HutClipId {
    if (activity === 'active' || activity === 'thinking') {
        return 'active';
    }
    if (activity === 'sleeping') {
        return 'sleeping';
    }
    if (activity === 'dead') {
        return 'dead';
    }
    return 'idle';
}

function clipMode(clipId: HutClipId): 'loop' | 'hold-end' {
    if (clipId === 'dead') {
        return 'hold-end';
    }
    return 'loop';
}

export function createHutPresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let spriteEl: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let countsEl: HTMLElement | null = null;
    let activity: CharacterActivity = 'idle';
    let hovering = false;
    let clip: SpriteClip = hutSheet.clips.idle;
    let playingId: HutClipId | null = null;
    let mode: 'loop' | 'hold-end' = 'loop';
    let frameIndex = 0;
    let elapsed = 0;
    let raf = 0;
    let lastTs = 0;

    function currentClipId(): HutClipId {
        return activityClip(activity);
    }

    function applyFrame(frame: SpriteFrame) {
        if (!spriteEl) {
            return;
        }
        spriteEl.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
    }

    function playClip(clipId: HutClipId) {
        playingId = clipId;
        clip = hutSheet.clips[clipId];
        mode = clipMode(clipId);
        frameIndex = mode === 'hold-end' ? clip.frames.length - 1 : 0;
        elapsed = 0;
        lastTs = 0;
        const frame = clip.frames[frameIndex];
        if (frame) {
            applyFrame(frame);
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
        elapsed += ts - lastTs;
        lastTs = ts;
        if (elapsed < frame.duration) {
            return;
        }
        elapsed = 0;
        frameIndex = (frameIndex + 1) % clip.frames.length;
        const nextFrame = clip.frames[frameIndex];
        if (nextFrame) {
            applyFrame(nextFrame);
        }
    }

    return {
        mount(host, entity) {
            root = document.createElement('div');
            root.className = 'hut-presenter';
            root.innerHTML = `
                <div class="hut-sprite" aria-hidden="true"></div>
                <div class="cube-label"></div>
                <div class="cube-counts" hidden></div>
            `;
            spriteEl = root.querySelector('.hut-sprite');
            labelEl = root.querySelector('.cube-label');
            countsEl = root.querySelector('.cube-counts');
            if (spriteEl) {
                spriteEl.style.backgroundImage = `url(${hutSheet.url})`;
                spriteEl.style.backgroundSize = `${hutSheet.width}px ${hutSheet.height}px`;
            }
            if (labelEl) {
                labelEl.textContent = entity.label;
            }
            host.appendChild(root);
            activity = entity.activity ?? 'idle';
            this.update({
                activity,
                threadCounts: entity.threadCounts,
                label: entity.label,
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
                paintCounts(countsEl, signals.threadCounts);
            }
            if ('hover' in signals) {
                hovering = Boolean(signals.hover);
            }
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
            labelEl = null;
            countsEl = null;
        },
    };
}
