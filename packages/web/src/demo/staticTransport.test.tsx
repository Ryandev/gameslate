import { ServerWsMessageSchema, type ServerWsMessage } from '@gameslate/sdk';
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

    it('DEMO-16: a snapshot with no session is refused', () => {
        expect(() => staticTransport([])).toThrow(/no session/);
    });
});
