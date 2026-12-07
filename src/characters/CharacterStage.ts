import { forestGroundDropPx, forestGroundRatio } from '../forest/ForestGround.js';
import { createPresenterForKind } from './CharacterRegistry.js';
import { bandReach } from './presenters/BannerPresenter.js';
import { campReach } from './presenters/CampfirePresenter.js';
import type { CharacterPresenter } from './presenters/CharacterPresenter.js';
import type {
    CharacterEntity,
    FacePersonality,
    Placement,
    Pose,
    PresenterSignals,
} from './types.js';
import {
    acknowledgeThread,
    threadNeedsWave,
    workspaceNeedsWave,
} from './WaveAck.js';
import { playEffect } from '../audio/play.js';
import { goblinEh } from '../audio/sfx.js';

type StageLayout = 'compact' | 'thoughts';

const stageSidePad = 32;
// Between one camp's widest part and the next's.
const campGap = 30;
// No camp narrower than this, however quiet (the fire and its stones are ~100px).
const minCampWidth = 110;

/** Before a camp's name and counts are drawn: about how wide they'll be. */
function estimatedTextWidth(entity: CharacterEntity): number {
    const counts = entity.threadCounts
        ? Object.values(entity.threadCounts).filter((count) => count > 0).length * 58
        : 0;
    return Math.max(entity.label.length * 8.5, counts);
}


// Goblins (and the dead pile) stand about one goblin lower than the ground
// line. Their sprite frames leave 60px of empty space under the feet, so this
// still keeps their labels on screen.
const goblinDropPx = 48;

function dropFor(entity: CharacterEntity): number {
    return entity.kind === 'thread' || entity.kind === 'deadPile' ? goblinDropPx : 0;
}

// Goblin frames have 24 empty rows under the feet: 60px at their 2.5x.
const feetAboveBottomPx = 60;

export type StageItem = {
    entity: CharacterEntity;
    personality: FacePersonality;
    /** Has no spot in the row; stands wherever it's placed (setPlacement). */
    floating?: boolean;
};

type Slot = {
    entity: CharacterEntity;
    personality: FacePersonality;
    host: HTMLElement;
    thoughtEl: HTMLButtonElement | null;
    presenter: CharacterPresenter;
    /** No spot in the row (see StageItem). */
    floating: boolean;
    pose: Pose;
    signals: PresenterSignals;
};

export class CharacterStage {

    private root: HTMLElement;
    private slots = new Map<string, Slot>();
    private layout: StageLayout = 'compact';
    private onSelect: ((entity: CharacterEntity) => void) | null = null;
    private onHover: ((entity: CharacterEntity, hovering: boolean) => void) | null = null;
    private onThoughtClick: ((entity: CharacterEntity) => void) | null = null;
    private mountToken = 0;
    private order: string[] = [];
    private cellWidths: number[] = [];
    /** Each camp's name or counts, whichever is wider, as drawn (by id). */
    private textWidths = new Map<string, number>();
    /**
     * Fan the row out from a point (e.g. the camp's fire) instead of filling
     * it from the left: returns that point's x and the clear gap to leave on
     * each side of it, or null to fill from the left.
     */
    private fanFrom: (() => { x: number; gap: number } | null) | null = null;
    private placements = new Map<string, Placement>();
    private onRelayout: (() => void) | null = null;
    private resizeObserver: ResizeObserver;

    constructor(root: HTMLElement) {
        this.root = root;
        this.root.classList.add('character-stage');
        this.resizeObserver = new ResizeObserver(() => {
            this.relayout();
        });
        this.resizeObserver.observe(this.root);
        if (this.root.parentElement) {
            this.resizeObserver.observe(this.root.parentElement);
        }
    }

    setHandlers(handlers: {
        onSelect?: (entity: CharacterEntity) => void;
        /** The pointer went onto (true) or off (false) a character. */
        onHover?: (entity: CharacterEntity, hovering: boolean) => void;
        onThoughtClick?: (entity: CharacterEntity) => void;
        /** The stage was resized: anything placed relative to the scene may need moving. */
        onRelayout?: () => void;
    }) {
        this.onSelect = handlers.onSelect ?? null;
        this.onHover = handlers.onHover ?? null;
        this.onThoughtClick = handlers.onThoughtClick ?? null;
        this.onRelayout = handlers.onRelayout ?? null;
    }

    /** The stage element (stage pixels are relative to it). */
    get element(): HTMLElement {
        return this.root;
    }

    /**
     * Lay the row out from a point outwards, alternating right and left (the
     * first in the row nearest it); null goes back to filling from the left.
     */
    setFanFrom(fanFrom: (() => { x: number; gap: number } | null) | null) {
        this.fanFrom = fanFrom;
        this.relayout();
    }

    /** The character whose element this is (or is inside), if any. */
    characterAt(target: Element): CharacterEntity | null {
        const host = target.closest('.character-slot');
        for (const slot of this.slots.values()) {
            if (slot.host === host) {
                return slot.entity;
            }
        }
        return null;
    }

    /** Which way a character faces (1 right, the art's way; -1 left). */
    facingOf(id: string): 1 | -1 {
        return this.slots.get(id)?.signals.facing ?? 1;
    }

    /** A character's element, if it's on the stage. */
    characterElement(id: string): HTMLElement | null {
        return this.slots.get(id)?.host ?? null;
    }

    /** Where a character's feet are in its usual spot in the row. */
    homeOf(id: string): Placement | null {
        const slot = this.slots.get(id);
        if (!slot || slot.floating) {
            return null;
        }
        return {
            x: slot.pose.x,
            feetY: slot.pose.y + dropFor(slot.entity) - feetAboveBottomPx,
            scale: 1,
        };
    }

    /** Stand a character somewhere else (null: back in its usual spot). */
    setPlacement(id: string, placement: Placement | null) {
        if (placement) {
            this.placements.set(id, placement);
        } else {
            this.placements.delete(id);
        }
        const slot = this.slots.get(id);
        if (slot) {
            this.applyPose(slot);
        }
    }

    /** Pass extra signals (motion, facing) to a character's presenter. */
    signal(id: string, signals: PresenterSignals) {
        const slot = this.slots.get(id);
        if (!slot) {
            return;
        }
        slot.signals = { ...slot.signals, ...signals };
        slot.presenter.update(slot.signals);
    }

    /** Mark a character's host element (e.g. to hide labels while huddled). */
    setFlag(id: string, flag: string, on: boolean) {
        this.slots.get(id)?.host.classList.toggle(flag, on);
    }

    async setCharacters(
        items: StageItem[],
        layout: StageLayout = 'compact',
    ) {
        this.layout = layout;
        const rowItems = items.filter((item) => !item.floating);
        this.order = rowItems.map((item) => item.entity.id);
        this.cellWidths = rowItems.map((item) => this.cellWidthFor(item.entity));
        const nextIds = new Set(items.map((item) => item.entity.id));
        for (const [id, slot] of this.slots) {
            if (!nextIds.has(id)) {
                slot.presenter.unmount();
                slot.thoughtEl?.remove();
                slot.host.remove();
                this.slots.delete(id);
                this.placements.delete(id);
            }
        }
        const count = rowItems.length;
        const toMount: Array<{
            index: number;
            item: StageItem;
        }> = [];
        for (const item of items) {
            const index = item.floating ? -1 : this.order.indexOf(item.entity.id);
            const existing = this.slots.get(item.entity.id);
            const pose = this.layoutPose(index, count);
            if (existing) {
                existing.entity = item.entity;
                existing.personality = item.personality;
                existing.floating = Boolean(item.floating);
                existing.pose = pose;
                existing.presenter.updateEntity?.(item.entity);
                this.syncActivity(existing);
                this.syncThought(existing);
                this.applyPose(existing);
                continue;
            }
            toMount.push({ index, item });
        }
        await this.mountInChunks(toMount, count);
        // Measured once laid out (the counts paint on the next frame).
        requestAnimationFrame(() => this.fitCampText());
    }

    destroy() {
        this.mountToken += 1;
        this.resizeObserver.disconnect();
        for (const slot of this.slots.values()) {
            slot.presenter.unmount();
            slot.thoughtEl?.remove();
            slot.host.remove();
        }
        this.slots.clear();
        this.order = [];
    }

    /**
     * Camps' names and counts as drawn: once they're on screen their real
     * widths replace the estimates, and the row closes up (or opens out) to fit.
     */
    private fitCampText() {
        let changed = false;
        for (const [index, id] of this.order.entries()) {
            const slot = this.slots.get(id);
            if (!slot || (slot.entity.kind !== 'workspace' && slot.entity.kind !== 'band')) {
                continue;
            }
            const label = slot.host.querySelector<HTMLElement>('.cube-label')?.offsetWidth ?? 0;
            const counts = slot.host.querySelector<HTMLElement>('.cube-counts')?.offsetWidth ?? 0;
            const width = Math.max(label, counts);
            if (!width || this.textWidths.get(id) === width) {
                continue;
            }
            this.textWidths.set(id, width);
            this.cellWidths[index] = this.cellWidthFor(slot.entity);
            changed = true;
        }
        if (changed) {
            this.relayout();
        }
    }

    private relayout() {
        const count = this.order.length;
        for (const [index, id] of this.order.entries()) {
            const slot = this.slots.get(id);
            if (!slot) {
                continue;
            }
            slot.pose = this.layoutPose(index, count);
            this.applyPose(slot);
        }
        this.onRelayout?.();
    }

    private async mountInChunks(
        toMount: Array<{
            index: number;
            item: StageItem;
        }>,
        count: number,
    ) {
        const token = ++this.mountToken;
        const chunkSize = 24;
        for (let start = 0; start < toMount.length; start += chunkSize) {
            if (token !== this.mountToken) {
                return;
            }
            const chunk = toMount.slice(start, start + chunkSize);
            for (const entry of chunk) {
                this.mountSlot(entry.index, count, entry.item);
            }
            if (start + chunkSize < toMount.length) {
                await new Promise<void>((resolve) => {
                    requestAnimationFrame(() => resolve());
                });
            }
        }
    }

    private mountSlot(
        index: number,
        count: number,
        item: StageItem,
    ) {
        if (this.slots.has(item.entity.id)) {
            return;
        }
        const host = document.createElement('button');
        host.type = 'button';
        host.className = 'character-slot';
        host.setAttribute('aria-label', item.entity.label);
        this.root.appendChild(host);
        const presenter = createPresenterForKind(item.entity.kind);
        presenter.mount(host, item.entity, item.personality);
        const slot: Slot = {
            entity: item.entity,
            personality: item.personality,
            host,
            thoughtEl: null,
            presenter,
            floating: Boolean(item.floating),
            pose: this.layoutPose(index, count),
            signals: {
                activity: item.entity.activity ?? 'idle',
            },
        };
        this.syncActivity(slot);
        this.syncThought(slot);
        this.bindSlotEvents(slot);
        this.slots.set(item.entity.id, slot);
        this.applyPose(slot);
    }

    private syncActivity(slot: Slot) {
        const activity = slot.entity.activity ?? 'idle';
        const needsWave = slot.entity.kind === 'workspace' || slot.entity.kind === 'band'
            ? workspaceNeedsWave(slot.entity.id)
            : slot.entity.kind === 'thread'
                ? threadNeedsWave(slot.entity.id)
                : false;
        slot.signals = {
            ...slot.signals,
            activity,
            needsWave,
            threadCounts: slot.entity.threadCounts,
            label: slot.entity.label,
            detail: slot.entity.detail,
            members: slot.entity.members,
        };
        slot.presenter.update(slot.signals);
    }

    private syncThought(slot: Slot) {
        const thought = slot.entity.thought?.trim();
        if (!thought || this.layout !== 'thoughts') {
            slot.thoughtEl?.remove();
            slot.thoughtEl = null;
            return;
        }
        if (!slot.thoughtEl) {
            const thoughtEl = document.createElement('button');
            thoughtEl.type = 'button';
            thoughtEl.className = 'thought-text';
            thoughtEl.addEventListener('click', (event) => {
                event.stopPropagation();
                this.onThoughtClick?.(slot.entity);
            });
            this.root.appendChild(thoughtEl);
            slot.thoughtEl = thoughtEl;
        }
        slot.thoughtEl.textContent = thought;
        const isBusyThought = thought === 'thinking' || thought === 'active';
        slot.thoughtEl.classList.toggle('is-thinking', isBusyThought);
        slot.thoughtEl.setAttribute('aria-label', `Open thread: ${slot.entity.label}`);
    }

    private bindSlotEvents(slot: Slot) {
        slot.host.addEventListener('pointerenter', () => {
            slot.signals = {
                ...slot.signals,
                hover: true,
            };
            slot.presenter.update(slot.signals);
            this.onHover?.(slot.entity, true);
        });
        slot.host.addEventListener('pointerleave', () => {
            slot.signals = {
                ...slot.signals,
                hover: false,
            };
            slot.presenter.update(slot.signals);
            this.onHover?.(slot.entity, false);
        });
        slot.host.addEventListener('click', () => {
            if (slot.entity.kind === 'thread') {
                void playEffect('goblin', goblinEh(slot.entity.id));
                acknowledgeThread(slot.entity.id);
                this.syncActivity(slot);
            }
            this.onSelect?.(slot.entity);
        });
    }

    private groundY(): number {
        const maxY = Math.max(0, this.root.clientHeight - 52);
        const shell = this.root.closest('.app-shell');
        if (!(shell instanceof HTMLElement)) {
            return maxY;
        }
        const shellRect = shell.getBoundingClientRect();
        const rootRect = this.root.getBoundingClientRect();
        const target = shellRect.top
            + shellRect.height * forestGroundRatio
            + forestGroundDropPx
            - rootRect.top;
        return Math.min(target, maxY);
    }

    private cellWidthFor(entity: CharacterEntity): number {
        if (entity.kind === 'workspace' || entity.kind === 'band') {
            // As wide as the camp needs: its art with the goblins it has (a
            // busy camp spreads out, a quiet one bunches up), or its name and
            // counts underneath if they're wider, and a gap to the next.
            const goblins = entity.members?.length ?? 0;
            const art = 2 * (entity.kind === 'band' ? bandReach(goblins) : campReach(goblins));
            const text = this.textWidths.get(entity.id) ?? estimatedTextWidth(entity);
            return Math.ceil(Math.max(art, text, minCampWidth)) + campGap;
        }
        return this.layout === 'thoughts' ? 160 : 140;
    }

    private layoutPose(index: number, count: number): Pose {
        const fallback = this.layout === 'thoughts' ? 160 : 140;
        const widthAt = (i: number) => this.cellWidths[i] ?? fallback;
        const sidePad = stageSidePad;
        const parentWidth = this.root.parentElement?.clientWidth ?? this.root.clientWidth;
        const fan = this.fanFrom?.() ?? null;
        let x: number;
        let contentWidth: number;
        if (fan) {
            // Outwards from the point: right, left, right... the first nearest.
            // The left can't scroll past the start, so once it's full the
            // rest carry on to the right.
            let right = fan.x + fan.gap;
            let left = fan.x - fan.gap;
            x = sidePad;
            for (let i = 0; i < Math.max(1, count); i += 1) {
                const width = widthAt(i);
                const goLeft = i % 2 === 1 && left - width >= sidePad;
                const at = goLeft ? left - width / 2 : right + width / 2;
                if (goLeft) {
                    left -= width;
                } else {
                    right += width;
                }
                if (i === index) {
                    x = at;
                }
            }
            contentWidth = right + sidePad;
        } else {
            let offset = 0;
            for (let i = 0; i < index; i += 1) {
                offset += widthAt(i);
            }
            x = sidePad + offset + widthAt(index) / 2;
            let total = 0;
            for (let i = 0; i < Math.max(1, count); i += 1) {
                total += widthAt(i);
            }
            contentWidth = sidePad * 2 + total;
        }
        // Floating characters (index -1) have no cell; they're placed instead.
        if (index < 0) {
            x = sidePad;
        }
        const y = this.groundY();
        this.root.style.width = `${Math.max(parentWidth, contentWidth)}px`;
        this.root.style.minWidth = `${Math.max(parentWidth, contentWidth)}px`;
        return {
            x,
            y,
            scale: 1,
            bob: 0,
        };
    }

    private applyPose(slot: Slot) {
        const placed = this.placements.get(slot.entity.id);
        if (placed) {
            // Feet at (x, feetY), scaled about the bottom of the slot so the
            // feet stay put; nearer the front draws on top.
            slot.host.style.left = `${placed.x}px`;
            slot.host.style.top = `${placed.feetY + feetAboveBottomPx * placed.scale}px`;
            slot.host.style.transformOrigin = '50% 100%';
            slot.host.style.transform = `translate(-50%, -100%) scale(${placed.scale})`;
            slot.host.style.zIndex = `${100 + Math.round(placed.feetY)}`;
            slot.host.style.visibility = '';
            return;
        }
        if (slot.floating) {
            // Not placed yet: keep it out of sight.
            slot.host.style.visibility = 'hidden';
            return;
        }
        slot.host.style.left = `${slot.pose.x}px`;
        slot.host.style.top = `${slot.pose.y + dropFor(slot.entity)}px`;
        slot.host.style.transformOrigin = '';
        slot.host.style.transform = `translate(-50%, -100%) translateY(${slot.pose.bob}px) scale(${slot.pose.scale})`;
        slot.host.style.zIndex = `${100 + Math.round(slot.pose.y + dropFor(slot.entity) - feetAboveBottomPx)}`;
        slot.host.style.visibility = '';
        if (slot.thoughtEl) {
            slot.thoughtEl.style.left = `${slot.pose.x}px`;
            slot.thoughtEl.style.top = `${slot.pose.y + dropFor(slot.entity) - 8}px`;
            slot.thoughtEl.style.transform = 'translate(-50%, -100%)';
        }
    }

}
