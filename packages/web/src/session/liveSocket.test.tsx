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

function open(
    log: (...args: unknown[]) => void = vi.fn(),
    onConsent?: LiveSocketOptions['onConsent'],
    onAppMayHaveChanged?: LiveSocketOptions['onAppMayHaveChanged'],
) {
    const sink = {
        setConnStatus: vi.fn(),
        bumpRegistrySync: vi.fn(),
        bumpGuides: vi.fn(),
        setGameRunning: vi.fn(),
        setUnsupportedGame: vi.fn(),
        setUnsupportedVersion: vi.fn(),
        setReadingStopped: vi.fn(),
        setConnectedClients: vi.fn(),
        setPcFacts: vi.fn(),
        adoptSession: vi.fn(),
        setPackViews: vi.fn(),
        mergeEvents: vi.fn(),
        appendEvent: vi.fn(),
        showSpotlight: vi.fn(),
        showTrail: vi.fn(),
        setCompletedPins: vi.fn(),
        setCustomPins: vi.fn(),
        dropCustomPin: vi.fn(),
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
        onConsent,
        onAppMayHaveChanged,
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

    it("SETTINGS-107: the daemon's first-time prompt state is handed on, and is never counted as a message this page can't take", () => {
        const onConsent = vi.fn();
        const { onIncompatible } = open(vi.fn(), onConsent);
        const state = {
            type: 'consent:state',
            problem: null,
            prompts: [],
            paused: [],
            blockedAllowed: [],
            waiting: [],
            reading: [],
        };
        for (let i = 0; i < 5; i++) FakeSocket.last.receive(state);
        expect(onConsent).toHaveBeenCalledTimes(5);
        expect(onConsent).toHaveBeenCalledWith(state);
        expect(onIncompatible).not.toHaveBeenCalled();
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
    onmessage: ((ev: { data: unknown }) => void) | null = null;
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
        setUnsupportedVersion: vi.fn(),
        setReadingStopped: vi.fn(),
        setConnectedClients: vi.fn(),
        setPcFacts: vi.fn(),
        adoptSession: vi.fn(),
        setPackViews: vi.fn(),
        mergeEvents: vi.fn(),
        appendEvent: vi.fn(),
        showSpotlight: vi.fn(),
        showTrail: vi.fn(),
        setCompletedPins: vi.fn(),
        setCustomPins: vi.fn(),
        dropCustomPin: vi.fn(),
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

describe('openLiveSocket default line', () => {
    afterEach(() => {
        for (const dispose of disposers.splice(0)) dispose();
        vi.unstubAllGlobals();
    });

    it('DEMO-01: with no transport given the page opens its own /ws, and its messages reach the sink', () => {
        const urls: string[] = [];
        class UrlSocket extends FakeSocket {
            constructor(url: string) {
                super();
                urls.push(url);
            }
        }
        vi.stubGlobal('WebSocket', UrlSocket);
        const { sink } = open();
        expect(urls).toHaveLength(1);
        expect(urls[0]).toMatch(/^wss?:\/\/[^/]+\/ws$/);
        FakeSocket.last.receive(validPatch);
        expect(sink.applyPatch).toHaveBeenCalledOnce();
    });
});

describe('openLiveSocket waking', () => {
    /* a socket the browser is still opening, as the page sees it for the first moments */
    class Connecting extends FakeSocket {
        static made: Connecting[] = [];
        override readyState = 0;
        constructor() {
            super();
            Connecting.made.push(this);
        }
    }
    beforeEach(() => {
        Connecting.made = [];
        vi.stubGlobal('WebSocket', Connecting);
    });
    afterEach(() => {
        for (const dispose of disposers.splice(0)) dispose();
        vi.unstubAllGlobals();
    });

    const wake = (): void => {
        /* a phone coming back fires both */
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('online'));
    };

    it('NETWORK-23: a wake while a socket is still connecting opens no second one', () => {
        open();
        expect(Connecting.made).toHaveLength(1);
        wake();
        expect(Connecting.made).toHaveLength(1);
        expect(Connecting.made[0]?.close).not.toHaveBeenCalled();
    });

    it('NETWORK-23: a wake rescues an attempt that has been connecting for a while, closing it', () => {
        vi.useFakeTimers();
        try {
            open();
            const stuck = Connecting.made[0];
            if (stuck === undefined) throw new Error('no socket');
            vi.advanceTimersByTime(4_000);
            wake();
            expect(Connecting.made).toHaveLength(1);
            vi.advanceTimersByTime(1_500);
            wake();
            expect(Connecting.made).toHaveLength(2);
            expect(stuck.close).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it('NETWORK-23: a wake after the socket closed opens a new one, once', () => {
        open();
        const first = Connecting.made[0];
        if (first === undefined) throw new Error('no socket');
        first.readyState = 3;
        wake();
        expect(Connecting.made).toHaveLength(2);
    });

    it('SHELL-62: a wake asks whether the PC serves another app, with the link open or not', () => {
        const asked = vi.fn();
        open(vi.fn(), undefined, asked);
        const first = Connecting.made[0];
        if (first === undefined) throw new Error('no socket');
        first.readyState = 1;
        document.dispatchEvent(new Event('visibilitychange'));
        expect(asked).toHaveBeenCalledTimes(1);
        first.readyState = 3;
        document.dispatchEvent(new Event('visibilitychange'));
        expect(asked).toHaveBeenCalledTimes(2);
    });

    it('SHELL-62: a page going to the background asks nothing', () => {
        const asked = vi.fn();
        open(vi.fn(), undefined, asked);
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        hidden.mockRestore();
        expect(asked).not.toHaveBeenCalled();
    });

    it('SHELL-63: the link coming back after it dropped asks; the first connection does not', () => {
        vi.useFakeTimers();
        try {
            const asked = vi.fn();
            open(vi.fn(), undefined, asked);
            const first = Connecting.made[0];
            if (first === undefined) throw new Error('no socket');
            first.readyState = 1;
            first.onopen?.();
            expect(asked).not.toHaveBeenCalled();
            first.readyState = 3;
            first.onclose?.();
            vi.advanceTimersByTime(10_000);
            const second = Connecting.made[1];
            if (second === undefined) throw new Error('no second socket');
            expect(asked).not.toHaveBeenCalled();
            second.readyState = 1;
            second.onopen?.();
            expect(asked).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });
});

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
        /* a fresh cursor takes the patch (its session is not known yet) */
        expect(sink.applyPatch).toHaveBeenCalledOnce();
    });

    it('DEMO-02: a transport that goes silent and never reports its close is closed and reopened', () => {
        const { onDisconnected } = openOn(() => new QuietTransport());
        vi.advanceTimersByTime(6_000);
        const first = QuietTransport.made[0];
        expect(first?.close).toHaveBeenCalledOnce();
        expect(onDisconnected).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(2_000);
        expect(QuietTransport.made).toHaveLength(2);
    });

    it("DEMO-02: a reopened transport that is already open gets its own silence window, not the first one's leftovers", () => {
        openOn(() => new QuietTransport());
        /* the first goes quiet and is replaced at about 6 s + backoff (<= 2 s) */
        vi.advanceTimersByTime(8_000);
        expect(QuietTransport.made).toHaveLength(2);
        const second = QuietTransport.made[1];
        /* open when made, never says onopen: it must not be closed on the next watchdog tick */
        vi.advanceTimersByTime(3_000);
        expect(second?.close).not.toHaveBeenCalled();
        expect(QuietTransport.made).toHaveLength(2);
        /* but a second silence of its own length does close it */
        vi.advanceTimersByTime(6_000);
        expect(second?.close).toHaveBeenCalledOnce();
    });

    it('DEMO-02: a close reported by the transport as well as by the watchdog reconnects once', () => {
        const { onDisconnected } = openOn(() => new QuietTransport());
        vi.advanceTimersByTime(6_000);
        QuietTransport.made[0]?.onclose?.();
        expect(onDisconnected).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(2_000);
        expect(QuietTransport.made).toHaveLength(2);
    });
});
