import {
    skeletonPileForDeadCount,
    skeletonPileSheet,
    type SkeletonPileClipId,
    type SpriteFrame,
} from '../../assets/skeleton-pile/SkeletonPileSheet.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type { PresenterSignals } from '../types.js';

export function createSkeletonPilePresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let spriteEl: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let detailEl: HTMLElement | null = null;
    let hovering = false;
    let clipId: SkeletonPileClipId | null = null;
    let deadCount = 0;

    function applyFrame(frame: SpriteFrame) {
        if (!spriteEl) {
            return;
        }
        spriteEl.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
    }

    function syncClip(count: number) {
        const nextId = skeletonPileForDeadCount(count);
        if (!nextId || !spriteEl) {
            return;
        }
        deadCount = count;
        if (nextId === clipId) {
            return;
        }
        clipId = nextId;
        const frame = skeletonPileSheet.clips[nextId].frames[0];
        if (frame) {
            applyFrame(frame);
        }
    }

    function syncLabels(label: string, detail?: string) {
        if (labelEl) {
            labelEl.textContent = label;
        }
        if (!detailEl) {
            return;
        }
        const text = detail?.trim();
        detailEl.hidden = !text;
        detailEl.textContent = text ?? '';
    }

    return {
        mount(host, entity) {
            root = document.createElement('div');
            root.className = 'skeleton-pile-presenter';
            root.innerHTML = `
                <div class="skeleton-pile-sprite" aria-hidden="true"></div>
                <div class="cube-label"></div>
                <div class="cube-detail" hidden></div>
            `;
            spriteEl = root.querySelector('.skeleton-pile-sprite');
            labelEl = root.querySelector('.cube-label');
            detailEl = root.querySelector('.cube-detail');
            if (spriteEl) {
                spriteEl.style.backgroundImage = `url(${skeletonPileSheet.url})`;
                spriteEl.style.backgroundSize = `${skeletonPileSheet.width}px ${skeletonPileSheet.height}px`;
            }
            host.appendChild(root);
            syncLabels(entity.label, entity.detail);
            syncClip(entity.threadCounts?.dead ?? entity.pileThreads?.length ?? 0);
            this.update({
                activity: 'dead',
                threadCounts: entity.threadCounts,
                hover: false,
            });
        },
        update(signals: PresenterSignals) {
            if (!root) {
                return;
            }
            if ('threadCounts' in signals && signals.threadCounts) {
                syncClip(signals.threadCounts.dead);
            }
            if ('label' in signals || 'detail' in signals) {
                syncLabels(signals.label ?? labelEl?.textContent ?? '', signals.detail);
            }
            if ('hover' in signals) {
                hovering = Boolean(signals.hover);
            }
            root.classList.toggle('is-hover', hovering);
            root.classList.toggle('is-selected', Boolean(signals.selected));
            root.classList.toggle('is-pile', deadCount > 1);
        },
        unmount() {
            root?.remove();
            root = null;
            spriteEl = null;
            labelEl = null;
            detailEl = null;
        },
    };
}
