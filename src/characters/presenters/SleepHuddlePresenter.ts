import { goblinSheet } from '../../assets/goblin-scout/GoblinSheet.js';
import { loadGoblinTunics, pickGoblinTunic } from '../../assets/goblin-scout/GoblinTunics.js';
import { addSleepingBag, syncSleepingBag } from '../sleepingBag.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type { CharacterEntity, PresenterSignals } from '../types.js';

/**
 * The thread view's sleeping goblins, curled up together in one heap by the
 * fire (each in its own tunic). Clicking the heap lists them.
 */

// Where each sleeper lies, back to front: x offset and how far back (px).
const spots: Array<{ dx: number; back: number; flip: boolean }> = [
    { dx: -34, back: 14, flip: false },
    { dx: 30, back: 13, flip: true },
    { dx: 0, back: 7, flip: false },
    { dx: -50, back: 2, flip: true },
    { dx: 46, back: 1, flip: false },
    { dx: -16, back: -6, flip: true },
    { dx: 18, back: -7, flip: false },
];

export function createSleepHuddlePresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let heapEl: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let detailEl: HTMLElement | null = null;
    let sleepers: Array<{ el: HTMLElement; bag: HTMLElement; frame: number; elapsed: number }> = [];
    let shownIds = '';
    let hovering = false;
    let raf = 0;
    let lastTs = 0;

    function paintSleepers(entity: Pick<CharacterEntity, 'pileThreads'>) {
        const ids = (entity.pileThreads ?? []).map((thread) => thread.id).slice(0, spots.length);
        const key = ids.join('|');
        if (!heapEl || key === shownIds) {
            return;
        }
        shownIds = key;
        heapEl.replaceChildren();
        sleepers = ids.map((id, index) => {
            const spot = spots[index]!;
            const el = document.createElement('div');
            el.className = 'goblin-sprite sleeper';
            el.style.left = `calc(50% + ${spot.dx}px)`;
            el.style.bottom = `${spot.back}px`;
            el.style.zIndex = `${100 - Math.round(spot.back)}`;
            el.style.backgroundImage = `url(${goblinSheet.url})`;
            el.style.backgroundSize = `${goblinSheet.width}px ${goblinSheet.height}px`;
            if (spot.flip) {
                el.style.transform = 'translateX(-50%) scale(-2.5, 2.5)';
            }
            const tunic = pickGoblinTunic(id);
            void loadGoblinTunics().then((urls) => {
                el.style.backgroundImage = `url(${urls[tunic]})`;
            });
            heapEl!.appendChild(el);
            // Each one breathes out of step with the others.
            const frames = goblinSheet.clips.sleeping.frames;
            const frame = index % frames.length;
            const elapsed = Math.random() * (frames[frame]?.duration ?? 0);
            return { el, bag: addSleepingBag(el), frame, elapsed };
        });
        for (const sleeper of sleepers) {
            applyFrame(sleeper);
        }
    }

    function applyFrame(sleeper: { el: HTMLElement; frame: number }) {
        const frame = goblinSheet.clips.sleeping.frames[sleeper.frame];
        if (frame) {
            sleeper.el.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
        }
    }

    function tick(ts: number) {
        raf = requestAnimationFrame(tick);
        const delta = lastTs ? ts - lastTs : 0;
        lastTs = ts;
        const frames = goblinSheet.clips.sleeping.frames;
        for (const sleeper of sleepers) {
            syncSleepingBag(sleeper.bag, true);
            sleeper.elapsed += delta;
            const duration = frames[sleeper.frame]?.duration ?? 400;
            if (sleeper.elapsed >= duration) {
                sleeper.elapsed = 0;
                sleeper.frame = (sleeper.frame + 1) % frames.length;
                applyFrame(sleeper);
            }
        }
    }

    function syncLabels(label: string, detail?: string) {
        if (labelEl) {
            labelEl.textContent = label;
        }
        if (detailEl) {
            const text = detail?.trim();
            detailEl.hidden = !text;
            detailEl.textContent = text ?? '';
        }
    }

    return {
        mount(host, entity) {
            root = document.createElement('div');
            root.className = 'goblin-presenter sleep-huddle-presenter pose-sleeping';
            root.innerHTML = `
                <div class="sleep-heap" aria-hidden="true"></div>
                <div class="cube-label"></div>
                <div class="cube-detail" hidden></div>
            `;
            heapEl = root.querySelector('.sleep-heap');
            labelEl = root.querySelector('.cube-label');
            detailEl = root.querySelector('.cube-detail');
            host.appendChild(root);
            syncLabels(entity.label, entity.detail);
            paintSleepers(entity);
            raf = requestAnimationFrame(tick);
        },
        update(signals: PresenterSignals) {
            if (!root) {
                return;
            }
            if ('label' in signals || 'detail' in signals) {
                syncLabels(signals.label ?? labelEl?.textContent ?? '', signals.detail);
            }
            if ('hover' in signals) {
                hovering = Boolean(signals.hover);
            }
            root.classList.toggle('is-hover', hovering);
        },
        updateEntity(entity) {
            paintSleepers(entity);
        },
        unmount() {
            cancelAnimationFrame(raf);
            raf = 0;
            root?.remove();
            root = null;
            heapEl = null;
            labelEl = null;
            detailEl = null;
            sleepers = [];
            shownIds = '';
        },
    };
}
