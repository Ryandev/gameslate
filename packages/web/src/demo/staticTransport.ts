import type { ServerWsMessage } from '@gameslate/sdk';
import type { LiveTransport, LiveTransportFactory } from '../session/liveSocket.js';
import { TRANSPORT_OPEN } from '../session/liveSocket.js';
import { guard } from '@gameslate/sdk';

/** The PC heartbeats every couple of seconds (liveSocket's watchdog allows 5.5 s of silence). */
const HEARTBEAT_MS = 2000;
const CLOSED = 3;

class StaticTransport implements LiveTransport {
    readyState: number = TRANSPORT_OPEN;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    private timer: number | undefined;

    constructor(
        private readonly messages: readonly ServerWsMessage[],
        private readonly sessionId: string,
        private seq: number,
    ) {
        queueMicrotask(() => this.start());
    }

    private deliver(m: ServerWsMessage): void {
        if (this.readyState === TRANSPORT_OPEN) {
            this.onmessage?.({ data: JSON.stringify(m) });
        }
    }

    private start(): void {
        /* closed before this microtask ran (StrictMode remounts): no heartbeat to leak */
        if (this.readyState !== TRANSPORT_OPEN) return;
        for (const m of this.messages) this.deliver(m);
        this.timer = window.setInterval(() => {
            this.deliver({
                type: 'heartbeat',
                sessionId: this.sessionId,
                seq: this.seq,
                timestamp: Date.now(),
            });
        }, HEARTBEAT_MS);
    }

    /** Nothing listens: the recorded session takes no commands. */
    send(): void {}

    close(): void {
        clearInterval(this.timer);
        this.readyState = CLOSED;
        this.onclose?.();
    }
}

/**
 * An in-page line that says what the snapshot recorded when opened, then heartbeats: the page
 * shows the recorded session with nothing else running. Every message reaches the app as the
 * PC's would, as JSON text through `onmessage`.
 */
export function staticTransport(messages: readonly ServerWsMessage[]): LiveTransportFactory {
    const first = messages.find(m => 'sessionId' in m);
    guard(first && 'sessionId' in first, 'the demo snapshot has no session');
    const seq = messages.reduce((top, m) => ('seq' in m ? Math.max(top, m.seq) : top), 0);
    return () => new StaticTransport(messages, first.sessionId, seq);
}
