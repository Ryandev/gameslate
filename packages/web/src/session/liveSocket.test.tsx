import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveSocketOptions } from './liveSocket.js';
import { openLiveSocket } from './liveSocket.js';

class FakeSocket {
    static last: FakeSocket;
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    constructor() {
        FakeSocket.last = this;
    }
    send = vi.fn();
    close = vi.fn();
    receive(msg: unknown) {
        this.onmessage?.({ data: typeof msg === 'string' ? msg : JSON.stringify(msg) });
    }
}

const validPatch = {
    type: 'state:patch',
    sessionId: '',
    seq: 1,
    baseSeq: 0,
    timestamp: 1,
    gameId: 'g',
    patch: {},
    removed: [],
};
const { timestamp: _omitted, ...patchWithoutTimestamp } = validPatch;

const disposers: Array<() => void> = [];

function open(log: (...args: unknown[]) => void = vi.fn()) {
    const sink = {
        setConnStatus: vi.fn(),
        bumpRegistrySync: vi.fn(),
        bumpGuides: vi.fn(),
        setGameRunning: vi.fn(),
        setUnsupportedGame: vi.fn(),
        setConnectedClients: vi.fn(),
        adoptSession: vi.fn(),
        setPackViews: vi.fn(),
        mergeEvents: vi.fn(),
        appendEvent: vi.fn(),
        showSpotlight: vi.fn(),
        showTrail: vi.fn(),
        setCompletedPins: vi.fn(),
        setCustomPins: vi.fn(),
        applyPatch: vi.fn(),
        currentGameId: () => 'g',
    } satisfies LiveSocketOptions['sink'];
    const onIncompatible = vi.fn();
    const dispose = openLiveSocket({
        sink,
        onSocket: () => undefined,
        onDisconnected: () => undefined,
        onIncompatible,
        log,
    });
    disposers.push(dispose);
    return { sink, onIncompatible, dispose };
}

describe('openLiveSocket rejected messages', () => {
    beforeEach(() => {
        vi.stubGlobal('WebSocket', FakeSocket);
    });
    afterEach(() => {
        for (const dispose of disposers.splice(0)) dispose();
        vi.unstubAllGlobals();
    });

    it('SHELL-19: a patch missing its timestamp is not applied, is logged by type and path (never its payload), and one alone shows nothing', () => {
        const log = vi.fn();
        const { sink, onIncompatible } = open(log);
        FakeSocket.last.receive({ ...patchWithoutTimestamp, secret: 'hunter2' });
        expect(sink.applyPatch).not.toHaveBeenCalled();
        expect(onIncompatible).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledOnce();
        const logged = JSON.stringify(log.mock.calls);
        expect(logged).toContain('state:patch');
        expect(logged).toContain('timestamp');
        expect(logged).not.toContain('hunter2');
        expect(log.mock.calls[0]).toContain(1);
    });

    it('SHELL-20: two rejected patches say nothing, the third says the page is out of date', () => {
        const { onIncompatible } = open();
        FakeSocket.last.receive(patchWithoutTimestamp);
        FakeSocket.last.receive(patchWithoutTimestamp);
        expect(onIncompatible).not.toHaveBeenCalled();
        FakeSocket.last.receive(patchWithoutTimestamp);
        expect(onIncompatible).toHaveBeenCalledOnce();
    });

    it('SHELL-20: a rejected game:stopped says it at once', () => {
        const { onIncompatible } = open();
        FakeSocket.last.receive({ type: 'game:stopped' });
        expect(onIncompatible).toHaveBeenCalledOnce();
    });

    it('SHELL-20: a rejected hello says the page is out of date', () => {
        const { onIncompatible } = open();
        FakeSocket.last.receive({ type: 'hello' });
        expect(onIncompatible).toHaveBeenCalledOnce();
    });

    it('SHELL-20: three messages that are not JSON say it too', () => {
        const { onIncompatible } = open();
        for (let i = 0; i < 3; i++) FakeSocket.last.receive('not json');
        expect(onIncompatible).toHaveBeenCalledOnce();
    });

    it('SHELL-20: a valid message still applies and says nothing', () => {
        const { sink, onIncompatible } = open();
        FakeSocket.last.receive(validPatch);
        expect(onIncompatible).not.toHaveBeenCalled();
        expect(sink.applyPatch).toHaveBeenCalledOnce();
    });
});

/** An in-page source: it never reports its own close, as the browser demo's engine reader may not. */
class QuietTransport {
    static made: QuietTransport[] = [];
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    send = vi.fn();
    close = vi.fn();
    constructor() {
        QuietTransport.made.push(this);
    }
}

function openOn(transport: () => QuietTransport) {
    const sink = {
        setConnStatus: vi.fn(),
        bumpRegistrySync: vi.fn(),
        bumpGuides: vi.fn(),
        setGameRunning: vi.fn(),
        setUnsupportedGame: vi.fn(),
        setConnectedClients: vi.fn(),
        adoptSession: vi.fn(),
        setPackViews: vi.fn(),
        mergeEvents: vi.fn(),
        appendEvent: vi.fn(),
        showSpotlight: vi.fn(),
        showTrail: vi.fn(),
        setCompletedPins: vi.fn(),
        setCustomPins: vi.fn(),
        applyPatch: vi.fn(),
        currentGameId: () => 'g',
    } satisfies LiveSocketOptions['sink'];
    const onDisconnected = vi.fn();
    const dispose = openLiveSocket({
        sink,
        transport,
        onSocket: () => undefined,
        onDisconnected,
        onIncompatible: vi.fn(),
    });
    disposers.push(dispose);
    return { sink, onDisconnected };
}

describe('openLiveSocket transport', () => {
    beforeEach(() => {
        QuietTransport.made = [];
        vi.useFakeTimers();
        /* a page that reached for /ws would build this: it must not */
        vi.stubGlobal('WebSocket', function Forbidden() {
            throw new Error('the page opened /ws although a transport was given');
        });
    });
    afterEach(() => {
        for (const dispose of disposers.splice(0)) dispose();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('DEMO-01: an in-page transport replaces /ws, and its messages reach the sink', () => {
        const { sink } = openOn(() => new QuietTransport());
        expect(QuietTransport.made).toHaveLength(1);
        QuietTransport.made[0]?.onmessage?.({ data: JSON.stringify(validPatch) });
        /* the patch's session is not the cursor's yet: it asks for a resync instead */
        expect(sink.applyPatch).toHaveBeenCalledOnce();
    });

    it('DEMO-02: a transport that goes silent and never reports its close is closed and reopened', () => {
        const { onDisconnected } = openOn(() => new QuietTransport());
        vi.advanceTimersByTime(6_000);
        const first = QuietTransport.made[0];
        expect(first?.close).toHaveBeenCalledOnce();
        expect(onDisconnected).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(2_000);
        expect(QuietTransport.made.length).toBeGreaterThan(1);
    });

    it('DEMO-02: a close reported by the transport as well as by the watchdog reconnects once', () => {
        const { onDisconnected } = openOn(() => new QuietTransport());
        vi.advanceTimersByTime(6_000);
        QuietTransport.made[0]?.onclose?.();
        expect(onDisconnected).toHaveBeenCalledOnce();
    });
});
