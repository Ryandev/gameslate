import { ServerWsMessageSchema } from '@gameslate/sdk';
import type { ConnCursor, LiveSink } from './liveMessages.js';
import { handleServerMessage, INITIAL_BACKOFF_MS } from './liveMessages.js';

const MAX_BACKOFF_MS = 8000;
const BACKOFF_GROWTH = 1.6;
const RECONNECT_JITTER_MS = 400;
const WATCHDOG_INTERVAL_MS = 2000;
/** The daemon heartbeats every couple of seconds; this much silence means a dead socket. */
const SILENCE_LIMIT_MS = 5500;

export interface LiveSocketOptions {
    pairingToken: string;
    sink: Omit<LiveSink, 'send'>;
    /** Called with each new socket (and null on dispose) so callers can send on it. */
    onSocket: (ws: WebSocket | null) => void;
    /** The connection dropped: offline, unless the daemon refused the token. */
    onDisconnected: () => void;
}

function socketUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
}

function parseMessage(data: unknown): ReturnType<typeof ServerWsMessageSchema.safeParse> | null {
    let raw: unknown;
    try {
        raw = JSON.parse(String(data));
    } catch {
        return null; /* not JSON: not a message from our daemon */
    }
    return ServerWsMessageSchema.safeParse(raw);
}

/**
 * Keeps a WebSocket to the daemon open: authenticates and resumes from the last sequence number,
 * reconnects with backoff, drops a silent socket, and retries at once when the page wakes or the
 * network comes back. Returns a function that closes it for good.
 */
export function openLiveSocket(opts: LiveSocketOptions): () => void {
    const cursor: ConnCursor = { sessionId: '', lastSeq: 0, backoffMs: INITIAL_BACKOFF_MS };
    let ws: WebSocket | null = null;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let lastMessageAt = Date.now();
    const sink: LiveSink = { ...opts.sink, send: payload => ws?.send(JSON.stringify(payload)) };

    const connect = (): void => {
        if (disposed) return;
        opts.sink.setConnStatus('connecting');
        const socket = new WebSocket(socketUrl());
        ws = socket;
        opts.onSocket(socket);
        socket.onopen = () => {
            lastMessageAt = Date.now();
            if (!opts.pairingToken) return;
            const resume = {
                lastSessionId: cursor.sessionId || undefined,
                lastSeq: cursor.lastSeq || undefined,
            };
            socket.send(JSON.stringify({ type: 'auth', token: opts.pairingToken, ...resume }));
        };
        socket.onmessage = ev => {
            lastMessageAt = Date.now();
            const parsed = parseMessage(ev.data);
            if (parsed?.success) handleServerMessage(parsed.data, cursor, sink);
        };
        socket.onclose = () => {
            if (disposed) return;
            opts.onDisconnected();
            const delay = Math.min(
                MAX_BACKOFF_MS,
                cursor.backoffMs + Math.random() * RECONNECT_JITTER_MS,
            );
            cursor.backoffMs = Math.min(MAX_BACKOFF_MS, cursor.backoffMs * BACKOFF_GROWTH);
            reconnectTimer = window.setTimeout(connect, delay);
        };
    };

    connect();
    const watchdogTimer = window.setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN && Date.now() - lastMessageAt > SILENCE_LIMIT_MS) {
            ws.close();
        }
    }, WATCHDOG_INTERVAL_MS);
    const onWake = (): void => {
        if (document.visibilityState !== 'visible' || ws?.readyState === WebSocket.OPEN) return;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        connect();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);

    return () => {
        disposed = true;
        opts.onSocket(null);
        if (reconnectTimer) clearTimeout(reconnectTimer);
        clearInterval(watchdogTimer);
        document.removeEventListener('visibilitychange', onWake);
        window.removeEventListener('online', onWake);
        ws?.close();
    };
}
