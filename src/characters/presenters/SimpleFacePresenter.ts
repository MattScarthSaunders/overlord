import type { CharacterPresenter } from './CharacterPresenter.js';
import type { PresenterSignals } from '../types.js';

const faceColors = ['#f2c14e', '#7eb6a4', '#e8a598'];

function mouthPath(variant: number): string {
    if (variant === 1) {
        return 'M38 72 Q50 84 62 72';
    }
    if (variant === 2) {
        return 'M40 74 Q50 70 60 74';
    }
    return 'M38 70 Q50 78 62 70';
}

export function createSimpleFacePresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let face: SVGElement | null = null;
    let labelEl: HTMLElement | null = null;
    let hovering = false;

    return {
        mount(host, entity, personality) {
            root = document.createElement('div');
            root.className = 'face-presenter';
            root.innerHTML = `
                <svg class="face-svg" viewBox="0 0 100 100" aria-hidden="true">
                    <circle class="face-head" cx="50" cy="50" r="40" />
                    <circle class="face-eye" cx="36" cy="44" r="5" />
                    <circle class="face-eye" cx="64" cy="44" r="5" />
                    <path class="face-mouth" d="${mouthPath(personality.faceVariant)}" fill="none" stroke-width="4" stroke-linecap="round" />
                </svg>
                <div class="face-label"></div>
            `;
            face = root.querySelector('.face-svg');
            labelEl = root.querySelector('.face-label');
            const head = root.querySelector('.face-head') as SVGCircleElement | null;
            if (head) {
                head.setAttribute(
                    'fill',
                    faceColors[personality.faceVariant % faceColors.length]!,
                );
            }
            if (labelEl) {
                labelEl.textContent = entity.label;
            }
            host.appendChild(root);
            this.update({});
        },
        update(signals: PresenterSignals) {
            if (!root || !face) {
                return;
            }
            hovering = Boolean(signals.hover);
            root.classList.toggle('is-hover', hovering);
            root.classList.toggle('is-selected', Boolean(signals.selected));
            face.style.transform = hovering
                ? 'translateY(-4px) scale(1.06)'
                : 'translateY(0) scale(1)';
        },
        unmount() {
            root?.remove();
            root = null;
            face = null;
            labelEl = null;
        },
    };
}
