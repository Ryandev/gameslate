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

function open() {
    const sink = {
        setConnStatus: vi.fn(),
        bumpRegistrySync: vi.fn(),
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
    });
    return { sink, onIncompatible, dispose };
}

describe('openLiveSocket rejected messages', () => {
    beforeEach(() => {
        vi.stubGlobal('WebSocket', FakeSocket);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('SHELL-19: a patch missing its timestamp is not applied, and one alone shows nothing', () => {
        const { sink, onIncompatible, dispose } = open();
        FakeSocket.last.receive(patchWithoutTimestamp);
        expect(sink.applyPatch).not.toHaveBeenCalled();
        expect(onIncompatible).not.toHaveBeenCalled();
        dispose();
    });

    it('SHELL-20: a rejected hello says the page is out of date', () => {
        const { onIncompatible, dispose } = open();
        FakeSocket.last.receive({ type: 'hello' });
        expect(onIncompatible).toHaveBeenCalledOnce();
        dispose();
    });

    it('SHELL-20: three messages that are not JSON say it too', () => {
        const { onIncompatible, dispose } = open();
        for (let i = 0; i < 3; i++) FakeSocket.last.receive('not json');
        expect(onIncompatible).toHaveBeenCalledOnce();
        dispose();
    });

    it('SHELL-20: a valid message still applies and says nothing', () => {
        const { sink, onIncompatible, dispose } = open();
        FakeSocket.last.receive(validPatch);
        expect(onIncompatible).not.toHaveBeenCalled();
        expect(sink.applyPatch).toHaveBeenCalledOnce();
        dispose();
    });
});
