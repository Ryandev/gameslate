import type { CustomMapPin, GameState, ServerWsMessage, SessionEvent } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import { pos, state } from '../testing/fixtures.js';
import type { ConnCursor, LiveSink } from './liveMessages.js';
import {
    appendEvent,
    dropNote,
    handleServerMessage,
    nextSavedAt,
    mergeRecentEvents,
    patchState,
    pushTrailPoint,
} from './liveMessages.js';

const ev = (id: string, gameId = 'g'): SessionEvent => ({
    id,
    timestamp: 0,
    gameId,
    kind: 'item_gained',
    key: id,
});

function fakeSink(currentGameId: string | null = 'g') {
    let gid = currentGameId;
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
        adoptSession: vi.fn((id: string) => {
            gid = id;
        }),
        mergeEvents: vi.fn(),
        appendEvent: vi.fn(),
        showSpotlight: vi.fn(),
        showTrail: vi.fn(),
        setCompletedPins: vi.fn(),
        setCustomPins: vi.fn(),
        dropCustomPin: vi.fn(),
        setPackViews: vi.fn(),
        applyPatch: vi.fn(),
        currentGameId: () => gid,
        send: vi.fn(),
    } satisfies LiveSink;
    return sink;
}

const cursor = (over: Partial<ConnCursor> = {}): ConnCursor => ({
    sessionId: 's1',
    lastSeq: 10,
    backoffMs: 5000,
    resyncAsked: false,
    ...over,
});

const hello = (
    over: Partial<Extract<ServerWsMessage, { type: 'hello' }>> = {},
): ServerWsMessage => ({
    type: 'hello',
    protocolVersion: 1,
    sessionId: 's2',
    seq: 3,
    hostname: 'pc',
    activeGameId: null,
    stateSchemaVersion: null,
    ...over,
});

describe('event lists', () => {
    it('merges recent events for one game without duplicates, keeping the last 60', () => {
        const prev = [ev('a'), ev('x', 'other')];
        expect(mergeRecentEvents(prev, [ev('a'), ev('b')], 'g').map(e => e.id)).toEqual(['a', 'b']);
        const many = Array.from({ length: 70 }, (_, i) => ev(`e${i}`));
        expect(mergeRecentEvents([], many, 'g')).toHaveLength(60);
    });

    it('appends a live event once', () => {
        const first = appendEvent([ev('a')], ev('b'));
        expect(first).toEqual({ events: [ev('a'), ev('b')], added: true });
        expect(appendEvent(first.events, ev('b')).added).toBe(false);
    });
});

describe('patchState', () => {
    const at = (roomId: number, y: number) => state({ position: pos(0, y, 0, roomId) });

    it('keeps the shown state while the player only moves within a room and floor band', () => {
        const prev = at(1, 0.5);
        const { stored, shown } = patchState(prev, { position: pos(9, 1.5, 0, 1) }, []);
        expect(shown).toBe(prev);
        expect(stored.position?.x).toBe(9);
    });

    it('shows the new state when a step comes with a removal', () => {
        const enemy = { id: 'e1', label: 'Guard', x: 0, y: 0, z: 0, roomId: 1 };
        const prev = { ...at(1, 0.5), enemies: [enemy] };
        const { shown } = patchState(prev, { position: pos(9, 1.5, 0, 1) }, ['enemies']);
        expect(shown).not.toBe(prev);
        expect('enemies' in shown).toBe(false);
    });

    it('shows the new state on a room change, a floor change or any other field', () => {
        const prev = at(1, 0);
        expect(patchState(prev, { position: pos(0, 0, 0, 2) }, []).shown).not.toBe(prev);
        expect(patchState(prev, { position: pos(0, 4, 0, 1) }, []).shown).not.toBe(prev);
        const withItem: Partial<GameState> = { inventory: ['bow'] };
        expect(patchState(prev, withItem, []).shown.inventory).toEqual(['bow']);
    });

    it('deletes the fields a patch removes, so stale actors and counters leave the screen', () => {
        const enemy = { id: 'e1', label: 'Guard', x: 0, y: 0, z: 0, roomId: 1 };
        const prev = state({ enemies: [enemy], counters: { hearts: 3 } });
        const { stored, shown } = patchState(prev, {}, ['enemies', 'counters']);
        expect('enemies' in stored).toBe(false);
        expect('counters' in stored).toBe(false);
        expect(shown).toBe(stored);
    });
});

describe('pushTrailPoint', () => {
    it('adds a point only after a real step, and caps the trail', () => {
        const trail = [pos(0, 0, 0)];
        pushTrailPoint(trail, pos(1, 0, 1));
        expect(trail).toHaveLength(1);
        pushTrailPoint(trail, pos(3, 0, 0));
        expect(trail).toHaveLength(2);
        for (let i = 0; i < 300; i++) pushTrailPoint(trail, pos(10 * i, 0, 0));
        expect(trail).toHaveLength(250);
    });
});

describe('handleServerMessage', () => {
    it('GUIDES-18: guides:changed makes the page read the guide list again, and nothing else', () => {
        const sink = fakeSink();
        handleServerMessage({ type: 'guides:changed' }, cursor(), sink);
        expect(sink.bumpGuides).toHaveBeenCalledTimes(1);
        expect(sink.bumpRegistrySync).not.toHaveBeenCalled();
        expect(sink.setConnStatus).not.toHaveBeenCalled();
    });

    it('GUIDES-18: a hello makes the page read the guide list again: a screen that was away missed the nudge', () => {
        const sink = fakeSink(null);
        handleServerMessage(
            { type: 'hello', sessionId: 's', seq: 1, activeGameId: null, gameTypes: [] } as never,
            cursor(),
            sink,
        );
        expect(sink.bumpGuides).toHaveBeenCalledTimes(1);
    });

    it('hello resets backoff, resumes the cursor and shows the last session when no game runs', () => {
        const sink = fakeSink(null);
        const cur = cursor();
        handleServerMessage(
            hello({
                lastSession: { gameId: 'g2', state: state() },
                recentEvents: [ev('a', 'g2'), ev('b', 'other')],
                connectedClients: 0,
            }),
            cur,
            sink,
        );
        expect(cur).toEqual({
            sessionId: 's2',
            lastSeq: 3,
            backoffMs: 600,
            resyncAsked: false,
        });
        expect(sink.setConnStatus).toHaveBeenCalledWith('live');
        expect(sink.setGameRunning).toHaveBeenCalledWith(false);
        expect(sink.setConnectedClients).toHaveBeenCalledWith(1);
        expect(sink.adoptSession).toHaveBeenCalledWith('g2', state(), true);
        expect(sink.mergeEvents).toHaveBeenCalledWith('g2', [ev('a', 'g2')]);
    });

    it('hello with a running game keeps its live state', () => {
        const sink = fakeSink();
        handleServerMessage(
            hello({ activeGameId: 'g', lastSession: { gameId: 'g', state: state() } }),
            cursor(),
            sink,
        );
        expect(sink.adoptSession).not.toHaveBeenCalled();
        expect(sink.setGameRunning).toHaveBeenCalledWith(true);
    });

    it('a game that starts is running, and one that quits is not, its state kept on screen', () => {
        const sink = fakeSink(null);
        handleServerMessage(hello(), cursor(), sink);
        expect(sink.setGameRunning).toHaveBeenLastCalledWith(false);
        handleServerMessage(
            {
                type: 'state:full',
                sessionId: 's2',
                seq: 4,
                timestamp: 0,
                gameId: 'g',
                stateSchemaVersion: 2,
                capabilities: [],
                state: state(),
            },
            cursor(),
            sink,
        );
        expect(sink.setGameRunning).toHaveBeenLastCalledWith(true);
        expect(sink.adoptSession).toHaveBeenLastCalledWith('g', state(), undefined);
        handleServerMessage(
            { type: 'game:stopped', sessionId: 's2', seq: 5, timestamp: 0, gameId: 'g' },
            cursor(),
            sink,
        );
        expect(sink.setGameRunning).toHaveBeenLastCalledWith(false);
        /* the quit game's state stays: nothing replaces or clears it */
        expect(sink.adoptSession).toHaveBeenCalledTimes(1);
        expect(sink.applyPatch).not.toHaveBeenCalled();
        expect(sink.setPackViews).not.toHaveBeenCalled();
        expect(sink.mergeEvents).not.toHaveBeenCalled();
        expect(sink.showSpotlight).not.toHaveBeenCalled();
        expect(sink.showTrail).not.toHaveBeenCalled();
        expect(sink.setCompletedPins).not.toHaveBeenCalled();
        expect(sink.setCustomPins).not.toHaveBeenCalled();
    });

    it('SHELL-33: the plain-words notice comes with the line, in the hello and in a change, and goes with it', () => {
        const version = {
            game: 'G',
            works: ['1.0'],
            supportUrl: null,
            buildId: 'abc',
        };
        const sink = fakeSink();
        handleServerMessage(
            hello({ unsupportedBuild: 'x', unsupportedVersion: version }),
            cursor(),
            sink,
        );
        expect(sink.setUnsupportedVersion).toHaveBeenLastCalledWith(version);
        handleServerMessage({ type: 'game:unsupported', detail: null }, cursor(), sink);
        expect(sink.setUnsupportedVersion).toHaveBeenLastCalledWith(null);
        handleServerMessage({ type: 'game:unsupported', detail: 'y', version }, cursor(), sink);
        expect(sink.setUnsupportedVersion).toHaveBeenLastCalledWith(version);
        handleServerMessage(
            {
                type: 'state:full',
                sessionId: 's',
                seq: 1,
                timestamp: 0,
                gameId: 'g',
                stateSchemaVersion: 2,
                capabilities: [],
                state: state(),
            },
            cursor(),
            sink,
        );
        expect(sink.setUnsupportedVersion).toHaveBeenLastCalledWith(null);
        /* a hello from an older PC says none */
        handleServerMessage(hello(), cursor(), sink);
        expect(sink.setUnsupportedVersion).toHaveBeenLastCalledWith(null);
    });

    it("shows a game the daemon can't read, and clears it once a readable game streams", () => {
        const sink = fakeSink();
        handleServerMessage(
            hello({ unsupportedBuild: 'Closed-source re-release' }),
            cursor(),
            sink,
        );
        expect(sink.setUnsupportedGame).toHaveBeenLastCalledWith('Closed-source re-release');
        handleServerMessage({ type: 'game:unsupported', detail: null }, cursor(), sink);
        expect(sink.setUnsupportedGame).toHaveBeenLastCalledWith(null);
        handleServerMessage({ type: 'game:unsupported', detail: 'again' }, cursor(), sink);
        handleServerMessage(
            {
                type: 'state:full',
                sessionId: 's',
                seq: 1,
                timestamp: 0,
                gameId: 'g',
                stateSchemaVersion: 2,
                capabilities: [],
                state: state(),
            },
            cursor(),
            sink,
        );
        expect(sink.setUnsupportedGame).toHaveBeenLastCalledWith(null);
    });

    it("REPORTS-25: a plugin's failed read is shown from hello and game:reading, and cleared by them", () => {
        const sink = fakeSink();
        const stopped = { gameId: 'g', plugin: 'Demo plugin', game: 'Game', problemId: 4 };
        handleServerMessage(hello({ readingStopped: stopped }), cursor(), sink);
        expect(sink.setReadingStopped).toHaveBeenLastCalledWith(stopped);
        handleServerMessage({ type: 'game:reading', stopped: null }, cursor(), sink);
        expect(sink.setReadingStopped).toHaveBeenLastCalledWith(null);
        handleServerMessage({ type: 'game:reading', stopped }, cursor(), sink);
        expect(sink.setReadingStopped).toHaveBeenLastCalledWith(stopped);
        /* a PC that doesn't say (an older daemon) has no line up */
        handleServerMessage(hello({}), cursor(), sink);
        expect(sink.setReadingStopped).toHaveBeenLastCalledWith(null);
    });

    it('asks for a resync on a gap instead of applying the patch', () => {
        const sink = fakeSink();
        const patch = (baseSeq: number): ServerWsMessage => ({
            type: 'state:patch',
            sessionId: 's1',
            seq: baseSeq + 1,
            baseSeq,
            timestamp: 0,
            gameId: 'g',
            patch: { inventory: ['bow'] },
        });
        const cur = cursor();
        handleServerMessage(patch(9), cur, sink);
        expect(sink.send).toHaveBeenCalledWith({ type: 'resync' });
        expect(sink.applyPatch).not.toHaveBeenCalled();
        handleServerMessage(patch(10), cur, sink);
        expect(sink.applyPatch).toHaveBeenCalledWith({ inventory: ['bow'] }, []);
        expect(cur.lastSeq).toBe(11);
    });

    describe('NETWORK-22: a resync is asked once', () => {
        const gapPatch = (baseSeq: number): ServerWsMessage => ({
            type: 'state:patch',
            sessionId: 's1',
            seq: baseSeq + 1,
            baseSeq,
            timestamp: 0,
            gameId: 'g',
            patch: { inventory: ['bow'] },
        });
        const full: ServerWsMessage = {
            type: 'state:full',
            sessionId: 's1',
            seq: 20,
            timestamp: 0,
            gameId: 'g',
            stateSchemaVersion: 2,
            capabilities: [],
            state: state(),
        };

        it('60 patches queued behind one gap send one resync, not 60', () => {
            const sink = fakeSink();
            const cur = cursor();
            for (let i = 0; i < 60; i += 1) handleServerMessage(gapPatch(50 + i), cur, sink);
            expect(sink.send).toHaveBeenCalledTimes(1);
            expect(sink.applyPatch).not.toHaveBeenCalled();
        });

        it('the full state answers it: a later gap asks again', () => {
            const sink = fakeSink();
            const cur = cursor();
            handleServerMessage(gapPatch(50), cur, sink);
            handleServerMessage(full, cur, sink);
            handleServerMessage(gapPatch(50), cur, sink);
            expect(sink.send).toHaveBeenCalledTimes(2);
        });

        it('a new hello (a reconnect) answers it too', () => {
            const sink = fakeSink();
            const cur = cursor();
            handleServerMessage(gapPatch(50), cur, sink);
            handleServerMessage(hello(), cur, sink);
            handleServerMessage(gapPatch(50), cur, sink);
            expect(sink.send).toHaveBeenCalledTimes(2);
        });
    });

    it("passes a patch's removed fields to the session", () => {
        const sink = fakeSink();
        handleServerMessage(
            {
                type: 'state:patch',
                sessionId: 's1',
                seq: 11,
                baseSeq: 10,
                timestamp: 0,
                gameId: 'g',
                patch: {},
                removed: ['npcs'],
            },
            cursor(),
            sink,
        );
        expect(sink.applyPatch).toHaveBeenCalledWith({}, ['npcs']);
    });

    it("hands the daemon's pack views to the session", () => {
        const sink = fakeSink();
        const views = { facts: ['day 1'], statusStrip: null, timelines: [] };
        handleServerMessage({ type: 'pack:views', gameId: 'g', views }, cursor(), sink);
        expect(sink.setPackViews).toHaveBeenCalledWith('g', views);
    });

    it("ignores another game's events", () => {
        const sink = fakeSink('g');
        const event = (gameId: string): ServerWsMessage => ({
            type: 'event',
            sessionId: 's1',
            seq: 11,
            event: ev('a', gameId),
        });
        handleServerMessage(event('other'), cursor(), sink);
        expect(sink.appendEvent).not.toHaveBeenCalled();
        handleServerMessage(event('g'), cursor(), sink);
        expect(sink.appendEvent).toHaveBeenCalledTimes(1);
    });

    it('passes overlay changes from other screens through', () => {
        const sink = fakeSink();
        handleServerMessage({ type: 'ui:trail', timestamp: 0, trail: null }, cursor(), sink);
        handleServerMessage(
            { type: 'ui:completedPins', timestamp: 0, completedPins: { g: ['k'] } },
            cursor(),
            sink,
        );
        expect(sink.showTrail).toHaveBeenCalledWith(null);
        expect(sink.setCompletedPins).toHaveBeenCalledWith({ g: ['k'] });
    });

    it('marks the session offline when the daemon shuts down', () => {
        const sink = fakeSink();
        handleServerMessage({ type: 'daemon:shutdown', timestamp: 0 }, cursor(), sink);
        expect(sink.setConnStatus).toHaveBeenLastCalledWith('offline');
    });
});

describe('a refused note (NETWORK-31)', () => {
    const note = (id: string): CustomMapPin => ({
        id,
        locationId: 'l',
        layerId: 'y',
        u: 0,
        v: 0,
        world: [0, 0, 0],
        label: id,
        createdAt: 0,
    });

    it('NETWORK-31: the page drops the one note the daemon named, and asks for nothing', () => {
        const sink = fakeSink();
        handleServerMessage(
            { type: 'ui:pinRefused', timestamp: 0, gameId: 'g', pinId: 'x', savedAt: 7 },
            cursor(),
            sink,
        );
        expect(sink.dropCustomPin).toHaveBeenCalledWith('g', 'x', 7);
        expect(sink.setCustomPins).not.toHaveBeenCalled();
        expect(sink.send).not.toHaveBeenCalled();
    });

    it('NETWORK-31: a refusal drops a note only when it is the save refused, and not one saved again since', () => {
        const at = (savedAt: number): CustomMapPin => ({ ...note('a'), savedAt });
        const held = { g: [at(1000)] };
        expect(dropNote(held, 'g', 'a', 1000)).toEqual({});
        /* saved again before the answer came (and perhaps kept): a later stamp stays */
        expect(dropNote({ g: [at(1001)] }, 'g', 'a', 1000)).toEqual({ g: [at(1001)] });
        /* a note this page never stamped is not the one refused */
        expect(dropNote({ g: [note('a')] }, 'g', 'a', 1000)).toEqual({ g: [note('a')] });
        /* two saves in one millisecond still differ */
        expect(nextSavedAt(at(1000), 1000)).toBe(1001);
        expect(nextSavedAt(at(1000), 5000)).toBe(5000);
        expect(nextSavedAt(undefined, 5000)).toBe(5000);
    });

    it('NETWORK-31: dropNote takes only that note, the game with its last one, and nothing for a note it lacks', () => {
        const a = { ...note('a'), savedAt: 5 };
        const held = { g: [a, note('b')], h: [note('c')] };
        expect(dropNote(held, 'g', 'a', 5)).toEqual({ g: [note('b')], h: [note('c')] });
        expect(dropNote({ g: [a], h: [note('c')] }, 'g', 'a', 5)).toEqual({ h: [note('c')] });
        expect(dropNote(held, 'g', 'zzz', 5)).toBe(held);
        expect(dropNote(held, 'nope', 'a', 5)).toBe(held);
    });
});
