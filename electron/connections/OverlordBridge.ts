import { randomUUID } from 'node:crypto';
import type { OverlordEvent } from '../Api.js';
import type { OverlordAgent } from '../overlord/OverlordAgent.js';

/** What the overlord is doing, as every connected device sees it. */
export type OverlordState = 'idle' | 'thinking' | 'talking';

/** A connected device, as the bridge talks to it. */
export interface DeviceLink {
    readonly name: string;
    readonly kind: string;
    /** Its replies are spoken aloud: ask him to keep them short and plain. */
    readonly spoken: boolean;
    state(state: OverlordState): void;
    /** More of his reply to this device's request. */
    replyDelta(turnId: string, text: string): void;
    replyDone(turnId: string, text: string): void;
    /** Something he did in the app along the way ("Opened agent-controller"). */
    action(turnId: string, text: string): void;
    failed(turnId: string, message: string): void;
}

export class OverlordBusyError extends Error {
    constructor() {
        super('The overlord is busy with another request. Try again in a moment.');
    }
}

type Turn = {
    id: string;
    link: DeviceLink;
    text: string;
    actions: string[];
    errors: string[];
    /** The chat entry his words currently stream into. */
    entryId: string | null;
};

/**
 * Between connected devices and the overlord: a device's request becomes a
 * message in his one conversation (marked with the device), and his reply,
 * actions and state go back out. One request at a time, like the app's own.
 */
export class OverlordBridge {
    private readonly links = new Set<DeviceLink>();
    private turn: Turn | null = null;
    private current: OverlordState = 'idle';

    constructor(private readonly overlord: OverlordAgent) {}

    get state(): OverlordState {
        return this.current;
    }

    attach(link: DeviceLink) {
        this.links.add(link);
        link.state(this.current);
    }

    detach(link: DeviceLink) {
        this.links.delete(link);
        if (this.turn?.link === link) {
            // Nobody to answer: let him finish, quietly.
            this.turn.link = silent;
        }
    }

    /** Ask him something from a device. Resolves with his whole reply. */
    async ask(link: DeviceLink, text: string, turnId: string = randomUUID()): Promise<{ reply: string; actions: string[] }> {
        if (this.overlord.busy || this.turn) {
            throw new OverlordBusyError();
        }
        const turn: Turn = { id: turnId, link, text: '', actions: [], errors: [], entryId: null };
        this.turn = turn;
        try {
            await this.overlord.send(text, { via: link.name, context: context(link) });
            if (turn.errors.length && !turn.text) {
                throw new Error(turn.errors.join(' '));
            }
            turn.link.replyDone(turn.id, turn.text);
            return { reply: turn.text, actions: turn.actions };
        } catch (caught) {
            const message = caught instanceof Error ? caught.message : String(caught);
            turn.link.failed(turn.id, message);
            throw caught;
        } finally {
            if (this.turn === turn) {
                this.turn = null;
            }
        }
    }

    /** The device that asked wants him to stop. */
    cancel(link: DeviceLink) {
        if (this.turn?.link === link) {
            this.overlord.stop();
        }
    }

    /** Every overlord event, whoever started the turn (the app or a device). */
    onOverlordEvent(event: OverlordEvent) {
        const turn = this.turn;
        if (event.type === 'busy') {
            this.setState(event.busy ? 'thinking' : 'idle');
        } else if (event.type === 'thinking') {
            this.setState('thinking');
        } else if (event.type === 'append') {
            this.setState('talking');
            if (turn && event.id === turn.entryId) {
                this.words(turn, event.text);
            }
        } else if (event.type === 'entry') {
            const { entry } = event;
            if (entry.role === 'overlord') {
                this.setState('talking');
                if (turn) {
                    // A new block of words after an action: a paragraph break.
                    if (turn.text && entry.text) {
                        this.words(turn, '\n\n');
                    }
                    turn.entryId = entry.id;
                    if (entry.text) {
                        this.words(turn, entry.text);
                    }
                }
            } else if (entry.role === 'action') {
                this.setState('thinking');
                if (turn) {
                    turn.entryId = null;
                    turn.actions.push(entry.text);
                    turn.link.action(turn.id, entry.text);
                }
            } else if (entry.role === 'error' && turn) {
                turn.errors.push(entry.text);
            }
        }
    }

    private words(turn: Turn, text: string) {
        turn.text += text;
        turn.link.replyDelta(turn.id, text);
    }

    private setState(state: OverlordState) {
        if (state === this.current) {
            return;
        }
        this.current = state;
        for (const link of this.links) {
            link.state(state);
        }
    }
}

/** What he's told about where a message came from. */
function context(link: DeviceLink): string {
    const from = `Sent to you from "${link.name}" (${link.kind}), a device connected to the app, not typed in the app itself.`;
    return link.spoken
        ? `${from} Your reply will be spoken aloud on it: answer in one to three short sentences, `
            + 'no markdown, lists, code or links.'
        : from;
}

const silent: DeviceLink = {
    name: '',
    kind: '',
    spoken: false,
    state: () => {},
    replyDelta: () => {},
    replyDone: () => {},
    action: () => {},
    failed: () => {},
};
