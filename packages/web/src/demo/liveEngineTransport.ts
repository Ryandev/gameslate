import type { GameState, PackViews, ServerWsMessage } from '@gameslate/sdk';
import type { LiveTransport, LiveTransportFactory } from '../session/liveSocket.js';
import { TRANSPORT_OPEN } from '../session/liveSocket.js';
import type { LiveRun } from './liveRunner.js';

const HEARTBEAT_MS = 2000;
export const LIVE_POLL_MS = 250;
const CLOSED = 3;

type StateMessage = Extract<ServerWsMessage, { type: 'state:full' }>;
type ViewsMessage = Extract<ServerWsMessage, { type: 'pack:views' }>;

/**
 * The live line of a page with an engine: the recorded opening (what the PC said on connecting),
 * then the plugin's own reading of the running engine, a few times a second, as the daemon would
 * send it. Until the engine and the plugin are up, the recording stays on screen; `getRun` is
 * asked each tick and may return null (not yet).
 */
class LiveEngineTransport implements LiveTransport {
    readyState: number = TRANSPORT_OPEN;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    private timers: number[] = [];
    private seq: number;
    private lastViews = '';

    constructor(
        private readonly messages: readonly ServerWsMessage[],
        private readonly template: StateMessage,
        private readonly viewsTemplate: ViewsMessage | undefined,
        private readonly getRun: () => LiveRun | null,
    ) {
        this.seq = messages.reduce((top, m) => ('seq' in m ? Math.max(top, m.seq) : top), 0);
        queueMicrotask(() => this.start());
    }

    private deliver(m: unknown): void {
        if (this.readyState === TRANSPORT_OPEN) {
            this.onmessage?.({ data: JSON.stringify(m) });
        }
    }

    private start(): void {
        for (const m of this.messages) this.deliver(m);
        this.timers.push(
            window.setInterval(
                () =>
                    this.deliver({
                        type: 'heartbeat',
                        sessionId: this.template.sessionId,
                        seq: this.seq,
                        timestamp: Date.now(),
                    }),
                HEARTBEAT_MS,
            ),
            window.setInterval(() => this.tick(), LIVE_POLL_MS),
        );
    }

    private tick(): void {
        const run = this.getRun();
        if (!run) return;
        const reading = run.poll();
        if (!reading) return;
        this.sendState(reading.state);
        if (reading.views) this.sendViews(reading.views);
    }

    private sendState(state: GameState): void {
        this.seq += 1;
        this.deliver({ ...this.template, seq: this.seq, timestamp: Date.now(), state });
    }

    private sendViews(views: PackViews): void {
        const message = { type: 'pack:views', gameId: this.template.gameId, views };
        const encoded = JSON.stringify({ ...this.viewsTemplate, ...message });
        if (encoded === this.lastViews) return;
        this.lastViews = encoded;
        this.deliver(JSON.parse(encoded));
    }

    send(): void {}

    close(): void {
        for (const t of this.timers) clearInterval(t);
        this.readyState = CLOSED;
        this.onclose?.();
    }
}

export function liveEngineTransport(
    messages: readonly ServerWsMessage[],
    getRun: () => LiveRun | null,
): LiveTransportFactory {
    const template = messages.find((m): m is StateMessage => m.type === 'state:full');
    if (!template) throw new Error('the demo snapshot has no state to base the live line on');
    const viewsTemplate = messages.find((m): m is ViewsMessage => m.type === 'pack:views');
    return () => new LiveEngineTransport(messages, template, viewsTemplate, getRun);
}
