import { campfireModeForCounts, type CampfireClipId } from '../../assets/campfire/CampfireSheet.js';
import { bannerHeight, bannerWidth, showBanner, type BannerArt } from '../../components/crest/bannerArt.js';
import { createCampGoblins, paintThreadCounts, type CampGoblins, type GoblinSpot } from './campGoblins.js';
import type { CharacterPresenter } from './CharacterPresenter.js';
import type { CharacterActivity, PresenterSignals, ThreadCounts } from '../types.js';

/**
 * A horde (a band, in the code): a provider's threads with no folder of their
 * own (see WorkspaceRecord.kind), standing in a tight huddle round a little
 * banner on a pole stuck in the ground, the provider's mark on its cloth
 * (bannerArt). No fire (so no marshmallows), but
 * otherwise like a campfire: the same scene size and scale, the goblins
 * animated by their threads, and the band dimming as its threads go to sleep
 * or die.
 */

// The campfire's scene, so a band sits in the camp like one.
const sceneWidth = 112;
const sceneHeight = 68;
const groundY = 58;
const poleX = 56;

/** As many goblins as fit the huddle. */
export const bandSize = 10;

// The huddle in fill order: [feet x, depth offset, faces left]. Everyone
// faces in towards the pole; negative depth stands further back, and the
// back pair stand behind the pole.
const huddle: Array<[number, number, boolean]> = [
    [49, 1, false],
    [63, 1, true],
    [40, -3, false],
    [72, -3, true],
    [31, 0, false],
    [81, 0, true],
    [47, -8, false],
    [65, -8, true],
    [23, -5, false],
    [89, -5, true],
];

const poleZ = 4;

// How far a goblin's body reaches either side of its feet, in scene pixels.
const goblinReach = 12;

/**
 * How far a band's art reaches from its middle, in screen pixels (drawn 2.4×
 * up like a campfire), with this many goblins in the huddle.
 */
export function bandReach(goblins: number): number {
    let reach = bannerWidth / 2;
    for (const [footX] of huddle.slice(0, goblins)) {
        reach = Math.max(reach, Math.abs(footX - sceneWidth / 2) + goblinReach);
    }
    return reach * 2.4;
}

const spots: GoblinSpot[] = huddle.map(([footX, depth, facesLeft]) => ({
    footX,
    footY: groundY + depth,
    facesLeft,
    zIndex: 10 + depth,
}));

// How far the pole's foot is pushed into the ground (behind the front row).
const poleSink = 7;

function moodFor(counts: ThreadCounts | undefined, activity: CharacterActivity): CampfireClipId {
    if (counts) {
        return campfireModeForCounts(counts);
    }
    if (activity === 'active' || activity === 'thinking') {
        return 'roaring';
    }
    if (activity === 'sleeping') {
        return 'smoking';
    }
    return activity === 'dead' ? 'charcoal' : 'small';
}

export function createBannerPresenter(): CharacterPresenter {
    let root: HTMLElement | null = null;
    let labelEl: HTMLElement | null = null;
    let countsEl: HTMLElement | null = null;
    let goblins: CampGoblins | null = null;
    let banner: BannerArt | null = null;
    let activity: CharacterActivity = 'idle';
    let counts: ThreadCounts | undefined;
    let hovering = false;
    // Same moods as a campfire's fire, without the fire: busy, idle, asleep, dead.
    let mood: CampfireClipId = 'small';
    let raf = 0;
    let lastTs = 0;

    function syncMood() {
        mood = moodFor(counts, activity);
        if (!root) {
            return;
        }
        for (const id of ['roaring', 'small', 'smoking', 'charcoal'] as const) {
            root.classList.toggle(`band-${id}`, id === mood);
        }
    }

    function tick(ts: number) {
        raf = requestAnimationFrame(tick);
        if (!lastTs) {
            lastTs = ts;
        }
        const delta = Math.min(ts - lastTs, 250);
        lastTs = ts;
        // A busy band is a little livelier, like goblins round a roaring fire.
        goblins?.tick(delta, mood === 'roaring' ? 1.25 : 1);
    }

    return {
        mount(host, entity) {
            root = document.createElement('div');
            root.className = 'banner-presenter';
            root.innerHTML = `
                <div class="band-scene" aria-hidden="true">
                    <canvas class="band-banner"></canvas>
                </div>
                <div class="cube-label"></div>
                <div class="cube-counts" hidden></div>
            `;
            const sceneEl = root.querySelector<HTMLElement>('.band-scene');
            const bannerEl = root.querySelector<HTMLCanvasElement>('.band-banner');
            labelEl = root.querySelector('.cube-label');
            countsEl = root.querySelector('.cube-counts');
            if (sceneEl) {
                sceneEl.style.width = `${sceneWidth}px`;
                sceneEl.style.height = `${sceneHeight}px`;
                goblins = createCampGoblins(sceneEl, spots, 'band-goblin', { fire: false });
            }
            if (bannerEl) {
                bannerEl.style.width = `${bannerWidth}px`;
                bannerEl.style.height = `${bannerHeight}px`;
                bannerEl.style.left = `${poleX - bannerWidth / 2}px`;
                bannerEl.style.top = `${groundY - poleSink - bannerHeight}px`;
                bannerEl.style.zIndex = String(poleZ);
                banner = showBanner(bannerEl, entity.crest ?? 'claude');
            }
            host.appendChild(root);
            activity = entity.activity ?? 'idle';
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
            syncMood();
            if (signals.members) {
                goblins?.sync(signals.members);
            }
        },
        unmount() {
            if (raf) {
                cancelAnimationFrame(raf);
            }
            raf = 0;
            banner?.stop();
            banner = null;
            goblins?.clear();
            goblins = null;
            root?.remove();
            root = null;
            labelEl = null;
            countsEl = null;
        },
    };
}
