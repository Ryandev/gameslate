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
        ipcSocketPath: path.join(tmp, 's.sock'),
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
        setGameRunning: ignore,
        setUnsupportedGame: ignore,
        setConnectedClients: ignore,
        setServerLlm: ignore,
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
        applyPatch: (patch, removed) => {
            if (current) current = patchState(current, patch, removed).stored;
        },
        currentGameId: () => 'g',
        showRefusal: ignore,
        send: ignore,
    };
    return { sink, current: () => current };
}

const lateJoinerState = (daemon: GameSlateDaemon) =>
    (daemon as unknown as { live: { currentState: GameState | null } }).live.currentState;

describe('a field the pack stops reporting', () => {
    it.each<[string, Partial<GameState>]>([
        ['enemies', { enemies: undefined }],
        ['npcs', { npcs: undefined }],
        ['variant (discrete)', { variant: undefined }],
        ['counters', { counters: undefined }],
    ])('%s: leaves a connected screen, which agrees with a late joiner', (_name, change) => {
        const { daemon, wire } = daemonOnWire();
        daemon.ingestGameState('g', 2, ['location'], sample);
        daemon.ingestGameState('g', 2, ['location'], { ...sample, ...change });

        const { sink, current } = screen();
        const cursor: ConnCursor = { sessionId: '', lastSeq: 0, backoffMs: 0 };
        for (const msg of wire) handleServerMessage(msg, cursor, sink);

        const expected = { ...sample, ...change };
        for (const key of Object.keys(change)) expect(current()).not.toHaveProperty(key);
        expect(current()).toEqual(expected);
        expect(current()).toEqual(lateJoinerState(daemon));
    });
});
