import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerWsMessageSchema, type GameState, type ServerWsMessage } from '@gameslate/sdk';
import { GameSlateDaemon } from '@gameslate/daemon';
import {
    handleServerMessage,
    patchState,
    type ConnCursor,
    type LiveSink,
} from '../packages/web/src/session/liveMessages.js';

/*
 * A field a pack stops reporting within one location must leave every screen: absent means "not
 * tracked" in the web app, and a screen that joins later gets a full state without it.
 */

const guard = { id: 'e1', label: 'Guard', x: 0, y: 0, z: 0, roomId: 1 };
const sample: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'street',
    position: { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 1 },
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [guard],
    npcs: [{ ...guard, id: 'n1', label: 'Shopkeeper' }],
    variant: 'randomizer',
    counters: { hearts: 3 },
};

let tmp = '';
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A daemon whose frames go through JSON and the protocol schema, as on the socket. */
function daemonOnWire(): { daemon: GameSlateDaemon; wire: ServerWsMessage[] } {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-removal-'));
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        localAssetsDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    const wire: ServerWsMessage[] = [];
    vi.spyOn(
        daemon as unknown as { broadcast: (m: ServerWsMessage) => void },
        'broadcast',
    ).mockImplementation(m => {
        wire.push(ServerWsMessageSchema.parse(JSON.parse(JSON.stringify(m))));
    });
    return { daemon, wire };
}

/** The web app's message handling, holding the state as the session hook does. */
function screen(): { sink: LiveSink; current: () => GameState | null } {
    let current: GameState | null = null;
    const ignore = () => {};
    const sink: LiveSink = {
        setConnStatus: ignore,
        bumpRegistrySync: ignore,
        bumpGuides: ignore,
        setGameRunning: ignore,
        setUnsupportedGame: ignore,
        setUnsupportedVersion: ignore,
        setReadingStopped: ignore,
        setConnectedClients: ignore,
        setPcFacts: ignore,
        adoptSession: (_gameId, state) => {
            current = state;
        },
        setPackViews: ignore,
        mergeEvents: ignore,
        appendEvent: ignore,
        showSpotlight: ignore,
        showTrail: ignore,
        setCompletedPins: ignore,
        setCustomPins: ignore,
        dropCustomPin: ignore,
        applyPatch: (patch, removed) => {
            if (current) current = patchState(current, patch, removed).stored;
        },
        currentGameId: () => 'g',
        send: ignore,
    };
    return { sink, current: () => current };
}

const lateJoinerState = (daemon: GameSlateDaemon) =>
    (daemon as unknown as { live: { currentState: GameState | null } }).live.currentState;

describe('a field the pack stops reporting', () => {
    /* an actor list is removed on its second absent sample (the first is held, below), and so is
     * the variant: held with the discrete progress until two samples agree (a torn one would
     * fake an objective event) */
    it.each<[string, Partial<GameState>, number]>([
        ['enemies', { enemies: undefined }, 2],
        ['npcs', { npcs: undefined }, 2],
        ['variant (discrete)', { variant: undefined }, 2],
        ['counters', { counters: undefined }, 1],
    ])('%s: leaves a connected screen, which agrees with a late joiner', (_name, change, polls) => {
        const { daemon, wire } = daemonOnWire();
        daemon.ingestGameState('g', 2, ['location'], sample);
        for (let i = 0; i < polls; i++) {
            daemon.ingestGameState('g', 2, ['location'], { ...sample, ...change });
        }

        const { sink, current } = screen();
        const cursor: ConnCursor = { sessionId: '', lastSeq: 0, backoffMs: 0, resyncAsked: false };
        for (const msg of wire) handleServerMessage(msg, cursor, sink);

        const expected = { ...sample, ...change };
        for (const key of Object.keys(change)) expect(current()).not.toHaveProperty(key);
        expect(current()).toEqual(expected);
        expect(current()).toEqual(lateJoinerState(daemon));
    });
});

/*
 * Packs leave an actor list out for a poll when they give up on a torn read (an expected state).
 * Within one location the screen keeps the list through one absent sample.
 */
describe('an actor list absent for one sample', () => {
    const moved = { ...guard, x: 5 };
    const noActors = { ...sample, enemies: undefined, npcs: undefined };

    function run(samples: GameState[]) {
        const { daemon, wire } = daemonOnWire();
        const { sink, current } = screen();
        const cursor: ConnCursor = { sessionId: '', lastSeq: 0, backoffMs: 0, resyncAsked: false };
        const ingest = (s: GameState) => {
            const from = wire.length;
            daemon.ingestGameState('g', 2, ['location'], s);
            for (const msg of wire.slice(from)) handleServerMessage(msg, cursor, sink);
        };
        for (const s of samples) ingest(s);
        return { daemon, wire, current, ingest };
    }
    const removals = (wire: ServerWsMessage[]) =>
        wire.flatMap(m => (m.type === 'state:patch' ? (m.removed ?? []) : []));

    it('between two present samples: no removal is sent and the screen keeps the list', () => {
        const { wire, current, ingest } = run([sample, noActors]);
        expect(removals(wire)).toEqual([]);
        expect(current()).toEqual(sample);
        ingest({ ...sample, enemies: [moved] });
        expect(removals(wire)).toEqual([]);
        expect(current()?.enemies).toEqual([moved]);
        /* the list came back, so the next gap is a first absent sample again */
        ingest(noActors);
        expect(removals(wire)).toEqual([]);
        expect(current()?.enemies).toEqual([moved]);
    });

    it('on two absent samples in a row: removed on the second', () => {
        const { wire, current, ingest } = run([sample, noActors]);
        expect(removals(wire)).toEqual([]);
        ingest(noActors);
        expect(removals(wire)).toEqual(['enemies', 'npcs']);
        expect(current()).toEqual(noActors);
    });

    it('an empty list is a real reading, sent at once', () => {
        const { wire, current, ingest } = run([sample, { ...sample, enemies: [] }]);
        expect(current()?.enemies).toEqual([]);
        /* [] is a present list, so a gap after it is held like any other */
        ingest(noActors);
        expect(removals(wire)).toEqual([]);
        expect(current()?.enemies).toEqual([]);
    });

    it('a location change during the hold starts afresh', () => {
        const inn = { ...sample, locationId: 'inn', enemies: [moved] };
        const { wire, current, ingest } = run([sample, noActors, inn]);
        expect(wire.filter(m => m.type !== 'event').at(-1)).toMatchObject({
            type: 'state:full',
            state: inn,
        });
        /* the hold in 'street' must not count as the first absent sample in 'inn' */
        ingest({ ...inn, enemies: undefined, npcs: undefined });
        expect(removals(wire)).toEqual([]);
        expect(current()).toEqual(inn);
    });

    it('a screen joining during the hold gets what a connected screen shows', () => {
        /* moved, so the held sample is sent: the late joiner must not see it without actors */
        const { daemon, current } = run([
            sample,
            { ...noActors, position: { x: 9, y: 0, z: 0, headingDeg: 0, roomId: 1 } },
        ]);
        expect(current()?.enemies).toEqual([guard]);
        expect(lateJoinerState(daemon)).toEqual(current());
    });
});
