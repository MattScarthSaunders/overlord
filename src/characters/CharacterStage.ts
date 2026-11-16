import { forestGroundDropPx, forestGroundRatio } from '../forest/ForestGround.js';
import { createActivePresenter } from './CharacterRegistry.js';
import type { CharacterPresenter } from './presenters/CharacterPresenter.js';
import type {
    CharacterEntity,
    FacePersonality,
    Pose,
    PresenterSignals,
} from './types.js';

type StageLayout = 'compact' | 'thoughts';

type Slot = {
    entity: CharacterEntity;
    personality: FacePersonality;
    host: HTMLElement;
    thoughtEl: HTMLButtonElement | null;
    presenter: CharacterPresenter;
    pose: Pose;
    signals: PresenterSignals;
};

export class CharacterStage {

    private root: HTMLElement;
    private slots = new Map<string, Slot>();
    private layout: StageLayout = 'compact';
    private onSelect: ((entity: CharacterEntity) => void) | null = null;
    private onThoughtClick: ((entity: CharacterEntity) => void) | null = null;
    private onHoverChange:
        | ((entity: CharacterEntity | null, clientX: number, clientY: number) => void)
        | null = null;
    private hoverDelayMs = 220;
    private hoverTimer: ReturnType<typeof setTimeout> | null = null;
    private hoveredId: string | null = null;
    private mountToken = 0;
    private order: string[] = [];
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
        onThoughtClick?: (entity: CharacterEntity) => void;
        onHoverChange?: (
            entity: CharacterEntity | null,
            clientX: number,
            clientY: number,
        ) => void;
        hoverDelayMs?: number;
    }) {
        this.onSelect = handlers.onSelect ?? null;
        this.onThoughtClick = handlers.onThoughtClick ?? null;
        this.onHoverChange = handlers.onHoverChange ?? null;
        this.hoverDelayMs = handlers.hoverDelayMs ?? 220;
    }

    async setCharacters(
        items: Array<{ entity: CharacterEntity; personality: FacePersonality }>,
        layout: StageLayout = 'compact',
    ) {
        this.layout = layout;
        this.order = items.map((item) => item.entity.id);
        const nextIds = new Set(this.order);
        for (const [id, slot] of this.slots) {
            if (!nextIds.has(id)) {
                slot.presenter.unmount();
                slot.thoughtEl?.remove();
                slot.host.remove();
                this.slots.delete(id);
            }
        }
        const count = items.length;
        const toMount: Array<{
            index: number;
            item: { entity: CharacterEntity; personality: FacePersonality };
        }> = [];
        for (const [index, item] of items.entries()) {
            const existing = this.slots.get(item.entity.id);
            const pose = this.layoutPose(index, count);
            if (existing) {
                existing.entity = item.entity;
                existing.personality = item.personality;
                existing.pose = pose;
                this.syncActivity(existing);
                this.syncThought(existing);
                this.applyPose(existing);
                continue;
            }
            toMount.push({ index, item });
        }
        await this.mountInChunks(toMount, count);
    }

    destroy() {
        this.mountToken += 1;
        this.resizeObserver.disconnect();
        if (this.hoverTimer) {
            clearTimeout(this.hoverTimer);
        }
        for (const slot of this.slots.values()) {
            slot.presenter.unmount();
            slot.thoughtEl?.remove();
            slot.host.remove();
        }
        this.slots.clear();
        this.order = [];
    }

    private relayout() {
        const count = this.order.length;
        if (!count) {
            return;
        }
        for (const [index, id] of this.order.entries()) {
            const slot = this.slots.get(id);
            if (!slot) {
                continue;
            }
            slot.pose = this.layoutPose(index, count);
            this.applyPose(slot);
        }
    }

    private async mountInChunks(
        toMount: Array<{
            index: number;
            item: { entity: CharacterEntity; personality: FacePersonality };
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
        item: { entity: CharacterEntity; personality: FacePersonality },
    ) {
        if (this.slots.has(item.entity.id)) {
            return;
        }
        const host = document.createElement('button');
        host.type = 'button';
        host.className = 'character-slot';
        host.setAttribute('aria-label', item.entity.label);
        this.root.appendChild(host);
        const presenter = createActivePresenter();
        presenter.mount(host, item.entity, item.personality);
        const slot: Slot = {
            entity: item.entity,
            personality: item.personality,
            host,
            thoughtEl: null,
            presenter,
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
        slot.signals = {
            ...slot.signals,
            activity,
            threadCounts: slot.entity.threadCounts,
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
        slot.host.addEventListener('pointerenter', (event) => {
            slot.signals = { ...slot.signals, hover: true };
            slot.presenter.update(slot.signals);
            this.hoveredId = slot.entity.id;
            if (this.hoverTimer) {
                clearTimeout(this.hoverTimer);
            }
            this.hoverTimer = setTimeout(() => {
                if (this.hoveredId !== slot.entity.id) {
                    return;
                }
                this.onHoverChange?.(slot.entity, event.clientX, event.clientY);
            }, this.hoverDelayMs);
        });
        slot.host.addEventListener('pointerleave', () => {
            slot.signals = { ...slot.signals, hover: false };
            slot.presenter.update(slot.signals);
            if (this.hoveredId === slot.entity.id) {
                this.hoveredId = null;
            }
            if (this.hoverTimer) {
                clearTimeout(this.hoverTimer);
                this.hoverTimer = null;
            }
            this.onHoverChange?.(null, 0, 0);
        });
        slot.host.addEventListener('click', () => {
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

    private layoutPose(index: number, count: number): Pose {
        const cellWidth = this.layout === 'thoughts' ? 160 : 140;
        const sidePad = 32;
        const x = sidePad + index * cellWidth + cellWidth / 2;
        const y = this.groundY();
        const parentWidth = this.root.parentElement?.clientWidth ?? this.root.clientWidth;
        const contentWidth = sidePad * 2 + Math.max(1, count) * cellWidth;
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
        slot.host.style.left = `${slot.pose.x}px`;
        slot.host.style.top = `${slot.pose.y}px`;
        slot.host.style.transform = `translate(-50%, -100%) translateY(${slot.pose.bob}px) scale(${slot.pose.scale})`;
        if (slot.thoughtEl) {
            slot.thoughtEl.style.left = `${slot.pose.x}px`;
            slot.thoughtEl.style.top = `${slot.pose.y - 8}px`;
            slot.thoughtEl.style.transform = 'translate(-50%, -100%)';
        }
    }

}
