import type { CharacterPresenter } from './CharacterPresenter.js';
import type {
    CharacterActivity,
    PresenterSignals,
    ThreadCounts,
} from '../types.js';

const skinColors = ['#8fd83a', '#7ecf2f', '#a0e04a'];
const hoverGestures = ['wave', 'dance', 'bow'] as const;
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

function gestureForId(id: string): (typeof hoverGestures)[number] {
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

export function createCubePeoplePresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let countsEl: HTMLElement | null = null;
    let activity: CharacterActivity = 'idle';

    return {
        mount(host, entity, personality) {
            const fill = skinColors[personality.faceVariant % skinColors.length]!;
            root = document.createElement('div');
            root.className = 'cube-presenter';
            root.dataset.gesture = gestureForId(entity.id);
            root.innerHTML = `
                <svg class="cube-svg" viewBox="0 0 120 130" aria-hidden="true">
                    <g class="cube-figure" transform="translate(60 68)">
                        <g class="cube-leg cube-leg-left">
                            <path class="cube-part" d="M-12 18 Q-14 34 -8 40 Q-2 34 -4 18 Z" />
                        </g>
                        <g class="cube-leg cube-leg-right">
                            <path class="cube-part" d="M4 18 Q2 34 8 40 Q14 34 12 18 Z" />
                        </g>
                        <g class="cube-body">
                            <ellipse class="cube-part" cx="0" cy="10" rx="14" ry="16" />
                        </g>
                        <g class="cube-head">
                            <path class="cube-part cube-ear cube-ear-left" d="M-32 -22 Q-56 -34 -48 -50 Q-36 -40 -28 -32 Z" />
                            <path class="cube-ear-inner cube-ear-left" d="M-34 -26 Q-48 -34 -42 -44 Q-34 -38 -30 -30 Z" />
                            <path class="cube-part cube-ear cube-ear-right" d="M32 -22 Q56 -34 48 -50 Q36 -40 28 -32 Z" />
                            <path class="cube-ear-inner cube-ear-right" d="M34 -26 Q48 -34 42 -44 Q34 -38 30 -30 Z" />
                            <ellipse class="cube-part" cx="0" cy="-18" rx="32" ry="28" />
                            <g class="cube-face">
                                <circle class="cube-blush" cx="-16" cy="-10" r="5" />
                                <circle class="cube-blush" cx="16" cy="-10" r="5" />
                                <g class="cube-eyes-open">
                                    <circle class="cube-eye" cx="-10" cy="-20" r="4.2" />
                                    <circle class="cube-eye" cx="10" cy="-20" r="4.2" />
                                    <circle class="cube-eye-glint" cx="-8.5" cy="-21.5" r="1.2" />
                                    <circle class="cube-eye-glint" cx="11.5" cy="-21.5" r="1.2" />
                                </g>
                                <g class="cube-eyes-happy">
                                    <path class="cube-eye-happy" d="M-14 -18 Q-10 -26 -6 -18" />
                                    <path class="cube-eye-happy" d="M6 -18 Q10 -26 14 -18" />
                                </g>
                                <g class="cube-eyes-sleep">
                                    <line class="cube-eye-sleep" x1="-15" y1="-20" x2="-5" y2="-20" />
                                    <line class="cube-eye-sleep" x1="5" y1="-20" x2="15" y2="-20" />
                                </g>
                                <ellipse class="cube-mouth-snore" cx="0" cy="-6" rx="3.5" ry="2.2" />
                            </g>
                            <g class="cube-sleep-zs">
                                <text x="28" y="-42" font-size="12">z</text>
                                <text x="38" y="-54" font-size="16">z</text>
                            </g>
                            <g class="cube-think-dots">
                                <circle cx="34" cy="-48" r="2.5" />
                                <circle cx="44" cy="-58" r="3.5" />
                                <circle cx="55" cy="-66" r="4.5" />
                            </g>
                        </g>
                        <g transform="translate(-12 4)">
                            <g class="cube-arm cube-arm-left">
                                <ellipse class="cube-part" cx="-2" cy="9" rx="6.5" ry="9.5" />
                            </g>
                        </g>
                        <g transform="translate(12 4)">
                            <g class="cube-arm cube-arm-right">
                                <ellipse class="cube-part" cx="2" cy="9" rx="6.5" ry="9.5" />
                            </g>
                        </g>
                    </g>
                </svg>
                <div class="cube-label"></div>
                <div class="cube-counts" hidden></div>
            `;
            labelEl = root.querySelector('.cube-label');
            countsEl = root.querySelector('.cube-counts');
            for (const node of root.querySelectorAll('.cube-part')) {
                node.setAttribute('fill', fill);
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
            root.classList.toggle('is-hover', Boolean(signals.hover));
            root.classList.toggle('is-selected', Boolean(signals.selected));
            root.classList.remove(
                'pose-idle',
                'pose-thinking',
                'pose-active',
                'pose-sleeping',
                'pose-dead',
            );
            root.classList.add(`pose-${activity}`);
        },
        unmount() {
            root?.remove();
            root = null;
            labelEl = null;
            countsEl = null;
        },
    };
}
