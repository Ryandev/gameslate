import { act } from 'react';
import type { GameState, ServerWsMessage } from '@gameslate/sdk';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveTransport } from '../session/liveSocket.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import { renderHook } from '../testing/renderHook.js';
import { STORAGE_KEYS } from '../appConfig.js';
import { useLiveSession } from './useLiveSession.js';

class FakeSocket {
    static last: FakeSocket;
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    constructor() {
        FakeSocket.last = this;
    }
    send = vi.fn();
    close = vi.fn();
}

beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket));
afterEach(() => vi.unstubAllGlobals());

describe('useLiveSession stale page', () => {
    it('SHELL-20: a rejected hello sets pageIsStale and the link no longer reads as live', () => {
        const hook = renderHook(() => useLiveSession());
        expect(hook.result.current.pageIsStale).toBe(false);
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify({ type: 'hello' }) }));
        expect(hook.result.current.pageIsStale).toBe(true);
        expect(hook.result.current.connStatus).toBe('offline');
        hook.unmount();
    });

    it('SHELL-20: a rejected patch alone leaves the page as it was', () => {
        const hook = renderHook(() => useLiveSession());
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify({ type: 'state:patch' }) }));
        expect(hook.result.current.pageIsStale).toBe(false);
        hook.unmount();
    });
});

describe('useLiveSession keeps no game', () => {
    const STATE = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'temple',
        position: { x: 0, y: 0, z: 0, headingDeg: 0 },
        inventory: [],
        objectives: {},
        flags: {},
    };
    beforeEach(() => localStorage.clear());

    it("SHELL-23: a game's state is neither restored from an old visit nor stored; its id is, for Last played", () => {
        localStorage.setItem('gameslate.lastState', JSON.stringify(STATE));
        localStorage.setItem('gameslate.lastGameId', 'old-game');
        const hook = renderHook(() => useLiveSession());
        expect(hook.result.current.gameState).toBeNull();
        expect(hook.result.current.gameId).toBe('old-game');
        expect(localStorage.getItem('gameslate.lastState')).toBeNull();
        act(() =>
            FakeSocket.last.onmessage?.({
                data: JSON.stringify({
                    type: 'state:full',
                    sessionId: 's',
                    seq: 1,
                    timestamp: 1,
                    gameId: 'new-game',
                    stateSchemaVersion: 2,
                    capabilities: [],
                    state: STATE,
                }),
            }),
        );
        expect(hook.result.current.gameId).toBe('new-game');
        expect(hook.result.current.gameState?.locationId).toBe('temple');
        expect(localStorage.getItem('gameslate.lastGameId')).toBe('new-game');
        expect(localStorage.getItem('gameslate.lastState')).toBeNull();
        hook.unmount();
    });
});

describe('useLiveSession transport', () => {
    it('DEMO-01: the transport the page provides is opened instead of /ws', () => {
        const opened = vi.fn((): LiveTransport => new FakeSocket());
        vi.stubGlobal('WebSocket', function Forbidden() {
            throw new Error('opened /ws');
        });
        function Probe() {
            useLiveSession();
            return null;
        }
        const root = createRoot(document.createElement('div'));
        act(() =>
            root.render(
                <LiveTransportContext.Provider value={opened}>
                    <Probe />
                </LiveTransportContext.Provider>,
            ),
        );
        expect(opened).toHaveBeenCalledOnce();
        act(() => root.unmount());
    });
});

describe("SHELL-28: this device's last played is never a game only on its title", () => {
    beforeEach(() => localStorage.clear());

    const played: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'town',
        position: { x: 1, y: 0, z: 2, headingDeg: 0 },
        objectives: {},
        flags: {},
    };
    /* an attract demo: a place and a moving player, on the title */
    const demo: GameState = { ...played, phase: 'title', locationId: 'e1m1' };
    const receive = (msg: ServerWsMessage) =>
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify(msg) }));
    const full = (gameId: string, state: GameState, seq: number): ServerWsMessage => ({
        type: 'state:full',
        sessionId: 's',
        seq,
        timestamp: 0,
        gameId,
        stateSchemaVersion: 2,
        capabilities: [],
        state,
    });
    const keptId = () => localStorage.getItem(STORAGE_KEYS.lastGameId);

    it('a game on its title is shown live, and the game played before stays the one kept', () => {
        const hook = renderHook(() => useLiveSession());
        receive(full('g', played, 1));
        expect(keptId()).toBe('g');
        receive(full('h', demo, 2));
        expect(hook.result.current.gameState).toEqual(demo);
        expect(hook.result.current.gameId).toBe('h');
        expect(keptId()).toBe('g');
        receive(full('h', { ...demo, phase: 'in_stage' }, 3));
        expect(keptId()).toBe('h');
        hook.unmount();
    });

    it('a game stopped on its title names the game played before, and shows none of the title', () => {
        const hook = renderHook(() => useLiveSession());
        receive(full('g', played, 1));
        receive(full('h', demo, 2));
        receive({ type: 'game:stopped', sessionId: 's', seq: 3, timestamp: 0, gameId: 'h' });
        expect(hook.result.current.gameId).toBe('g');
        expect(hook.result.current.gameState).toBeNull();
        /* the kept game is the current one for what arrives next, not the stopped title's */
        const event = {
            id: 'e',
            timestamp: 0,
            gameId: 'h',
            kind: 'item_gained' as const,
            key: 'x',
        };
        receive({ type: 'event', sessionId: 's', seq: 4, event });
        expect(hook.result.current.events).toEqual([]);
        hook.unmount();
    });

    it('a game stopped on its title, with nothing played kept, names no game', () => {
        const hook = renderHook(() => useLiveSession());
        receive(full('h', demo, 1));
        receive({ type: 'game:stopped', sessionId: 's', seq: 2, timestamp: 0, gameId: 'h' });
        expect(hook.result.current.gameId).toBeNull();
        expect(hook.result.current.gameState).toBeNull();
        hook.unmount();
    });
});
