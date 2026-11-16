import {
    goblinSheet,
    type GoblinClipId,
    type SpriteClip,
    type SpriteFrame,
} from '../../assets/goblin-scout/GoblinSheet.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type {
    CharacterActivity,
    PresenterSignals,
    ThreadCounts,
} from '../types.js';

const hoverGestures = ['wave', 'dance', 'bow'] as const;
type HoverGesture = (typeof hoverGestures)[number];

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
];

function gestureForId(id: string): HoverGesture {
    let hash = 0;
    for (const char of id) {
        hash = (hash + char.charCodeAt(0) * 17) % hoverGestures.length;
    }
    return hoverGestures[hash]!;
}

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

function activityClip(activity: CharacterActivity): GoblinClipId {
    if (activity === 'thinking') {
        return 'thinking';
    }
    if (activity === 'active') {
        return 'active';
    }
    if (activity === 'sleeping') {
        return 'sleeping';
    }
    return 'idle';
}

function clipMode(clipId: GoblinClipId): 'loop' | 'ping-pong' | 'hold-end' {
    if (clipId === 'sleeping') {
        return 'hold-end';
    }
    if (clipId === 'thinking' || clipId === 'wave' || clipId === 'bow') {
        return 'ping-pong';
    }
    return 'loop';
}

export function createGoblinScoutPresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let spriteEl: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let countsEl: HTMLElement | null = null;
    let activity: CharacterActivity = 'idle';
    let hovering = false;
    let gesture: HoverGesture = 'wave';
    let clip: SpriteClip = goblinSheet.clips.idle;
    let playingId: GoblinClipId | null = null;
    let mode: 'loop' | 'ping-pong' | 'hold-end' = 'loop';
    let frameIndex = 0;
    let direction = 1;
    let elapsed = 0;
    let raf = 0;
    let lastTs = 0;

    function currentClipId(): GoblinClipId {
        if (hovering && activity !== 'sleeping') {
            return gesture;
        }
        return activityClip(activity);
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
        }
    }

    return {
        mount(host, entity) {
            gesture = gestureForId(entity.id);
            root = document.createElement('div');
            root.className = 'goblin-presenter';
            root.dataset.gesture = gesture;
            root.innerHTML = `
                <div class="goblin-sprite" aria-hidden="true"></div>
                <div class="cube-label"></div>
                <div class="cube-counts" hidden></div>
            `;
            spriteEl = root.querySelector('.goblin-sprite');
            labelEl = root.querySelector('.cube-label');
            countsEl = root.querySelector('.cube-counts');
            if (spriteEl) {
                spriteEl.style.backgroundImage = `url(${goblinSheet.url})`;
                spriteEl.style.backgroundSize = `${goblinSheet.width}px ${goblinSheet.height}px`;
            }
            if (labelEl) {
                labelEl.textContent = entity.label;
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
            if (signals.activity) {
                activity = signals.activity;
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
