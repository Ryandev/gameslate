import { act } from 'react';
import type { GameState, ServerWsMessage } from '@mabelguide/sdk';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveTransport } from '../session/liveSocket.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import { renderHook } from '../testing/renderHook.js';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { LINK_GRACE_MS } from '../banners/NoGameBanner.js';
import { prompt, consentState } from '../testing/consent.js';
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

describe('useLiveSession and a new web app on the PC', () => {
    it('SHELL-62, SHELL-68: a page back from the background asks the PC for its app, but the demo page, which brings its own line, asks nothing', () => {
        document.head.innerHTML = '<script type="module" src="/assets/index-1.js"></script>';
        const ask = vi.fn(() =>
            Promise.resolve(new Response(JSON.stringify({ build: '/assets/index-1.js' }))),
        );
        vi.stubGlobal('fetch', ask);
        const quiet: LiveTransport = {
            readyState: 1,
            send: () => undefined,
            close: () => undefined,
            onopen: null,
            onclose: null,
            onmessage: null,
        };
        function Probe() {
            useLiveSession();
            return null;
        }
        const demo = createRoot(document.createElement('div'));
        act(() =>
            demo.render(
                <LiveTransportContext.Provider value={() => quiet}>
                    <Probe />
                </LiveTransportContext.Provider>,
            ),
        );
        document.dispatchEvent(new Event('visibilitychange'));
        expect(ask).not.toHaveBeenCalled();
        act(() => demo.unmount());

        const page = renderHook(() => useLiveSession());
        document.dispatchEvent(new Event('visibilitychange'));
        expect(ask).toHaveBeenCalledTimes(1);
        expect(ask).toHaveBeenCalledWith('/api/app-build', { cache: 'no-store' });
        page.unmount();
        document.head.innerHTML = '';
    });
});

describe('useLiveSession and the first-time question over a dropped link', () => {
    const HELLO = {
        type: 'hello',
        protocolVersion: 1,
        sessionId: 's',
        seq: 1,
        hostname: 'pc',
        activeGameId: 'g',
        stateSchemaVersion: 2,
    };
    const say = (msg: object) =>
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify(msg) }));

    it('FIRSTRUN-16: a question the PC answered while the link was down is not back when the link is: the desk sends nothing to say it is gone', () => {
        vi.useFakeTimers();
        const hook = renderHook(() => useLiveSession());
        say(HELLO);
        say({ ...consentState({ prompts: [prompt()] }) });
        expect(hook.result.current.consent?.prompts).toHaveLength(1);
        const first = FakeSocket.last;
        act(() => first.onclose?.());
        act(() => {
            vi.advanceTimersByTime(60_000);
        });
        expect(FakeSocket.last).not.toBe(first);
        say(HELLO);
        expect(hook.result.current.connStatus).toBe('live');
        expect(hook.result.current.consent).toBeNull();
        hook.unmount();
        vi.useRealTimers();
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
        localStorage.setItem('mabel.lastState', JSON.stringify(STATE));
        localStorage.setItem('mabel.lastGameId', 'old-game');
        const hook = renderHook(() => useLiveSession());
        expect(hook.result.current.gameState).toBeNull();
        expect(hook.result.current.gameId).toBe('old-game');
        expect(localStorage.getItem('mabel.lastState')).toBeNull();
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
        expect(localStorage.getItem('mabel.lastGameId')).toBe('new-game');
        expect(localStorage.getItem('mabel.lastState')).toBeNull();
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
    const hello: ServerWsMessage = {
        type: 'hello',
        protocolVersion: 1,
        sessionId: 's',
        seq: 0,
        hostname: 'pc',
        activeGameId: null,
        stateSchemaVersion: null,
    };
    /* the link is up before a game streams, as it always is */
    const connected = () => {
        const hook = renderHook(() => useLiveSession());
        receive(hello);
        return hook;
    };
    const keptId = () => localStorage.getItem(STORAGE_KEYS.lastGameId);

    it('a game on its title is shown live, and the game played before stays the one kept', () => {
        const hook = connected();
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
        const hook = connected();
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

    it('COOP-03: a stopped game keeps its last state, without its partners', () => {
        const hook = connected();
        const withPartner = { ...played, partners: [{ player: 2, locationId: 'woods' }] };
        receive(full('g', withPartner, 1));
        expect(hook.result.current.gameState?.partners).toHaveLength(1);
        receive({ type: 'game:stopped', sessionId: 's', seq: 2, timestamp: 0, gameId: 'g' });
        expect(hook.result.current.gameState).toEqual(played);
        hook.unmount();
    });

    it('a game stopped on its title, with nothing played kept, names no game', () => {
        const hook = connected();
        receive(full('h', demo, 1));
        receive({ type: 'game:stopped', sessionId: 's', seq: 2, timestamp: 0, gameId: 'h' });
        expect(hook.result.current.gameId).toBeNull();
        expect(hook.result.current.gameState).toBeNull();
        hook.unmount();
    });

    describe('SHELL-26: a daemon restart is held, as the stream status is', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());
        const wait = (ms: number) =>
            act(() => {
                vi.advanceTimersByTime(ms);
            });
        const shutdown = () => receive({ type: 'daemon:shutdown', timestamp: 0 });

        it('a game before play keeps its place until the hold ends, then names the last played', () => {
            const hook = connected();
            receive(full('g', played, 1));
            receive(full('h', demo, 2));
            shutdown();
            expect(hook.result.current.gameId).toBe('h');
            expect(hook.result.current.gameState).toEqual(demo);
            wait(LINK_GRACE_MS - 1);
            expect(hook.result.current.gameId).toBe('h');
            wait(1);
            expect(hook.result.current.gameId).toBe('g');
            expect(hook.result.current.gameState).toBeNull();
            hook.unmount();
        });

        it('a link back inside the hold, with the game still there, swaps nothing', () => {
            const hook = connected();
            receive(full('g', played, 1));
            receive(full('h', demo, 2));
            shutdown();
            wait(LINK_GRACE_MS - 1);
            receive(hello);
            receive(full('h', demo, 1));
            wait(LINK_GRACE_MS * 2);
            expect(hook.result.current.gameId).toBe('h');
            expect(hook.result.current.gameState).toEqual(demo);
            hook.unmount();
        });
    });
});

/* #111: on the gaming PC SotN's boot (`loading` in `menus`) was kept as the last session; a run's
 * states are the player's only once it reaches play (SHELL-28) */
describe("SHELL-28: this device's last played and the player's state wait for the run to reach play", () => {
    beforeEach(() => localStorage.clear());

    const play: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'castle',
        position: { x: 1, y: 0, z: 2, headingDeg: 0 },
        objectives: {},
        flags: {},
    };
    const boot: GameState = { ...play, phase: 'loading', locationId: 'menus', position: null };
    let seq = 0;
    const receive = (msg: ServerWsMessage) =>
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify(msg) }));
    /* `played`: the PC's verdict; left out, as the demo's engine does */
    const full = (gameId: string, state: GameState, played?: boolean) => {
        seq++;
        receive({
            type: 'state:full',
            sessionId: 's',
            seq,
            timestamp: 0,
            gameId,
            stateSchemaVersion: 2,
            capabilities: [],
            state,
            ...(played === undefined ? {} : { played }),
        });
    };
    const patch = (gameId: string, change: Partial<GameState>) => {
        seq++;
        receive({
            type: 'state:patch',
            sessionId: 's',
            seq,
            baseSeq: seq - 1,
            timestamp: 0,
            gameId,
            patch: change,
        });
    };
    const stop = (gameId: string) => {
        seq++;
        receive({ type: 'game:stopped', sessionId: 's', seq, timestamp: 0, gameId });
    };
    const keptId = () => localStorage.getItem(STORAGE_KEYS.lastGameId);
    /* the link is up before a game streams, as it always is */
    const connected = () => {
        seq = 0;
        const hook = renderHook(() => useLiveSession());
        receive({
            type: 'hello',
            protocolVersion: 1,
            sessionId: 's',
            seq: 0,
            hostname: 'pc',
            activeGameId: null,
            stateSchemaVersion: null,
        });
        return hook;
    };
    /* g was played before this page's run of h */
    const watchAfterG = () => {
        const hook = connected();
        full('g', play, true);
        stop('g');
        return hook;
    };

    it('boot, then the title, then play: h is the last played only once it plays', () => {
        const hook = watchAfterG();
        full('h', boot, false);
        expect(hook.result.current.gameState).toEqual(boot);
        expect(hook.result.current.playerPlace).toBeUndefined();
        patch('h', { phase: 'title' });
        patch('h', { phase: 'menu' });
        patch('h', { phase: 'loading' });
        expect(keptId()).toBe('g');
        full('h', play, true);
        expect(hook.result.current.playerPlace).toBe('castle');
        expect(keptId()).toBe('h');
        hook.unmount();
    });

    it('play, then a loading screen, then play: the state stays the player’s throughout', () => {
        const hook = watchAfterG();
        full('h', play, true);
        patch('h', { phase: 'loading' });
        expect(hook.result.current.playerPlace).toBe('castle');
        full('h', { ...play, locationId: 'keep' }, true);
        expect(hook.result.current.playerPlace).toBe('keep');
        expect(keptId()).toBe('h');
        hook.unmount();
    });

    it('play, then the pause menu: still the player’s, and the game stopping there keeps it shown', () => {
        const hook = watchAfterG();
        full('h', play, true);
        patch('h', { phase: 'paused' });
        expect(hook.result.current.playerPlace).toBe('castle');
        stop('h');
        expect(hook.result.current.gameId).toBe('h');
        expect(hook.result.current.gameState).toEqual({ ...play, phase: 'paused' });
        hook.unmount();
    });

    it('play, then quit to the title: h stays the last played, and the file select after is before play', () => {
        const hook = watchAfterG();
        full('h', play, true);
        patch('h', { phase: 'title' });
        expect(hook.result.current.playerPlace).toBeUndefined();
        patch('h', { phase: 'menu' });
        expect(hook.result.current.playerPlace).toBeUndefined();
        expect(keptId()).toBe('h');
        stop('h');
        expect(hook.result.current.gameId).toBe('h');
        expect(hook.result.current.gameState).toBeNull();
        hook.unmount();
    });

    it('a run that never reaches play is never the last played: stopped, the game before is named', () => {
        const hook = watchAfterG();
        full('h', boot, false);
        patch('h', { phase: 'title' });
        patch('h', { phase: 'menu' });
        stop('h');
        expect(keptId()).toBe('g');
        expect(hook.result.current.gameId).toBe('g');
        expect(hook.result.current.gameState).toBeNull();
        hook.unmount();
    });

    it('an intro cutscene before play is not play; the first stage after it is', () => {
        const hook = watchAfterG();
        full('h', { ...play, phase: 'cutscene', locationId: 'prologue' }, false);
        expect(hook.result.current.playerPlace).toBeUndefined();
        expect(keptId()).toBe('g');
        patch('h', { phase: 'in_stage' });
        expect(hook.result.current.playerPlace).toBe('prologue');
        expect(keptId()).toBe('h');
        hook.unmount();
    });

    it('a page that joins during the pause menu takes the PC’s word that it is play, and the game stopping there keeps it shown', () => {
        const hook = connected();
        full('h', { ...play, phase: 'paused' }, true);
        expect(hook.result.current.playerPlace).toBe('castle');
        expect(keptId()).toBe('h');
        stop('h');
        expect(hook.result.current.gameId).toBe('h');
        expect(hook.result.current.gameState).not.toBeNull();
        hook.unmount();
    });

    it('a page that joins after the title, on the file select, takes the PC’s word that it is before play', () => {
        const hook = connected();
        full('h', { ...play, phase: 'menu', locationId: 'menus' }, false);
        expect(hook.result.current.playerPlace).toBeUndefined();
        expect(keptId()).toBeNull();
        hook.unmount();
    });

    it('with no word from the source (the demo’s engine), play counts from the first stage the page sees', () => {
        const hook = watchAfterG();
        full('h', boot);
        expect(hook.result.current.playerPlace).toBeUndefined();
        full('h', play);
        expect(hook.result.current.playerPlace).toBe('castle');
        patch('h', { phase: 'paused' });
        expect(hook.result.current.playerPlace).toBe('castle');
        hook.unmount();
    });

    it('the PC’s word wins over what the page counted: told the file select is before play, it is', () => {
        const hook = watchAfterG();
        full('h', play, true);
        full('h', { ...play, phase: 'menu', locationId: 'menus' }, false);
        expect(hook.result.current.playerPlace).toBeUndefined();
        hook.unmount();
    });

    it('a new run of the same game starts before play again', () => {
        const hook = watchAfterG();
        full('g', { ...play, phase: 'paused' });
        expect(hook.result.current.playerPlace).toBeUndefined();
        hook.unmount();
    });

    it('with no word from the source, a page that reconnects counts play afresh: a title it missed does not leave the file select counted as play', () => {
        vi.useFakeTimers();
        try {
            const hook = watchAfterG();
            full('h', play);
            const dropped = FakeSocket.last;
            act(() => dropped.onclose?.());
            act(() => {
                vi.advanceTimersByTime(60_000);
            });
            expect(FakeSocket.last).not.toBe(dropped);
            /* the PC says hello again before anything else */
            receive({
                type: 'hello',
                protocolVersion: 1,
                sessionId: 's',
                seq: 0,
                hostname: 'pc',
                activeGameId: null,
                stateSchemaVersion: null,
            });
            /* meanwhile the player quit to the title and went on to the file select */
            full('h', { ...play, phase: 'menu', locationId: 'menus' });
            expect(hook.result.current.playerPlace).toBeUndefined();
            patch('h', { phase: 'in_stage', locationId: 'castle' });
            expect(hook.result.current.playerPlace).toBe('castle');
            hook.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it("the PC's kept session is the player's, whatever its phase", () => {
        seq = 0;
        const hook = renderHook(() => useLiveSession());
        receive({
            type: 'hello',
            protocolVersion: 1,
            sessionId: 's',
            seq: 0,
            hostname: 'pc',
            activeGameId: null,
            stateSchemaVersion: null,
            lastSession: { gameId: 'h', state: { ...play, phase: 'loading' } },
        });
        expect(hook.result.current.playerPlace).toBe('castle');
        expect(hook.result.current.gameId).toBe('h');
        expect(keptId()).toBe('h');
        hook.unmount();
    });
});

describe('useLiveSession unsupported game', () => {
    it("SHELL-32, SHELL-36: a dropped link leaves neither the plain words nor the developer's line they stand in for", () => {
        const hook = renderHook(() => useLiveSession());
        const say = (msg: ServerWsMessage) =>
            act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify(msg) }));
        act(() => FakeSocket.last.onopen?.());
        say({
            type: 'hello',
            protocolVersion: 1,
            sessionId: 's',
            seq: 0,
            hostname: 'pc',
            activeGameId: null,
            stateSchemaVersion: null,
        });
        say({
            type: 'game:unsupported',
            detail: 'soh.elf (buildId abc not in verified offset table)',
            version: { game: 'G', works: [], supportUrl: null, buildId: 'abc' },
        });
        expect(hook.result.current.connStatus).toBe('live');
        expect(hook.result.current.unsupportedGame).toContain('soh.elf');
        expect(hook.result.current.unsupportedVersion).not.toBeNull();
        say({ type: 'daemon:shutdown', timestamp: 0 });
        expect(hook.result.current.unsupportedVersion).toBeNull();
        expect(hook.result.current.unsupportedGame).toBeNull();
        hook.unmount();
    });
});

describe('useLiveSession and whose a route is (MAP-602)', () => {
    const say = (msg: object) =>
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify(msg) }));
    const heard = (trail: object | null) => say({ type: 'ui:trail', timestamp: 1, trail });
    const to = (x: number) => ({
        label: 'Wayfind',
        waypoints: [{ world: [x, 0, 0] as [number, number, number] }],
    });

    it("this screen's own stays its own when the PC tells it back; the next is another screen's", () => {
        const hook = renderHook(() => useLiveSession());
        act(() => hook.result.current.broadcastTrail(to(1)));
        const own = hook.result.current.activeTrail;
        expect(own).toEqual({ trail: to(1), seq: 1 });
        heard(to(1));
        expect(hook.result.current.activeTrail).toBe(own);
        heard(to(2));
        expect(hook.result.current.activeTrail).toMatchObject({
            trail: to(2),
            fromAnotherScreen: true,
        });
        hook.unmount();
    });

    it("a route sent on a link that dropped is not waited for on the next: the same one there is another screen's", () => {
        vi.useFakeTimers();
        const hook = renderHook(() => useLiveSession());
        act(() => hook.result.current.broadcastTrail(to(1)));
        const first = FakeSocket.last;
        act(() => first.onclose?.());
        act(() => {
            vi.advanceTimersByTime(60_000);
        });
        expect(FakeSocket.last).not.toBe(first);
        /* the PC never got it, and says no route is on; then another screen asks for the same */
        heard(null);
        heard(to(1));
        expect(hook.result.current.activeTrail).toMatchObject({
            trail: to(1),
            fromAnotherScreen: true,
        });
        hook.unmount();
        vi.useRealTimers();
    });
});
