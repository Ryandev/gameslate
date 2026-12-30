import { ServerWsMessageSchema, type ServerWsMessage } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openLiveSocket } from '../session/liveSocket.js';
import { staticTransport } from './staticTransport.js';

const hello: ServerWsMessage = ServerWsMessageSchema.parse({
    type: 'hello',
    protocolVersion: 1,
    sessionId: 's1',
    seq: 4,
    hostname: 'demo',
    activeGameId: 'doom',
    stateSchemaVersion: 1,
    unsupportedBuild: null,
    lastSession: null,
});

const sink = () => ({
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
    currentGameId: () => 'doom',
});

describe('the static transport', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('DEMO-16: the recorded messages reach the app as the PC would send them, then heartbeats keep the line from the silence watchdog', async () => {
        const s = sink();
        const onDisconnected = vi.fn();
        const dispose = openLiveSocket({
            sink: s,
            transport: staticTransport([hello]),
            onSocket: () => undefined,
            onDisconnected,
            onIncompatible: vi.fn(),
        });
        await vi.advanceTimersByTimeAsync(1);
        expect(s.setGameRunning).toHaveBeenCalledWith(true);
        s.setConnStatus.mockClear();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(onDisconnected).not.toHaveBeenCalled();
        expect(s.setConnStatus).toHaveBeenCalledWith('live');
        dispose();
    });

    it('DEMO-16: the whole recorded opening is replayed in its order, and a transport closed at once starts nothing', async () => {
        const full = ServerWsMessageSchema.parse({
            type: 'ui:completedPins',
            timestamp: 1,
            completedPins: {},
        });
        const views = ServerWsMessageSchema.parse({
            type: 'pack:views',
            gameId: 'doom',
            views: { facts: [], statusStrip: null, timelines: [] },
        });
        const make = staticTransport([hello, full, views]);
        const seen: string[] = [];
        const line = make();
        line.onmessage = ev => seen.push((JSON.parse(String(ev.data)) as { type: string }).type);
        await vi.advanceTimersByTimeAsync(0);
        expect(seen).toEqual(['hello', 'ui:completedPins', 'pack:views']);
        line.close();
        const quick = make();
        quick.onmessage = ev => seen.push(String(ev.data));
        quick.close();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(seen).toHaveLength(3);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('DEMO-16: a snapshot with no session is refused', () => {
        expect(() => staticTransport([])).toThrow(/no session/);
    });
});
