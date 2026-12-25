import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ServerWsMessageSchema, type CustomMapPin } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { newLiveSession } from '../live-session.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import type { Asker } from '../pairing/pairing.js';
import { UNPAIRED_PIN_LIMITS } from '../player/pin-store.js';
import { PlayerStore } from '../player/player-store.js';
import { broadcastTo, handleWsConnection, type WsHost } from './ws-session.js';
import { MAX_BUFFERED_BYTES, SocketCounts } from './ws-limits.js';

/* NETWORK-24: any device may write pins, so the games a note may name are the packs', and the
 * room unpaired devices may fill leaves the PC's and the paired devices' notes theirs */

let tmp = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ws-pins-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const note = (id: string): CustomMapPin => ({
    id,
    locationId: 'l',
    layerId: 'y',
    u: 0,
    v: 0,
    world: [0, 0, 0],
    label: 'n',
    createdAt: 0,
});

const PC_ASKER: Asker = { kind: 'pc' };
const ASKERS: Record<string, Asker> = {
    pc: PC_ASKER,
    paired: {
        kind: 'paired',
        device: { id: 'd1', name: 'Phone', lastSeen: 0, main: false },
        secret: 's',
    },
    unpaired: { kind: 'unpaired' },
};

async function serve(known: string[]) {
    const catalog = new PackCatalog([], [], NO_MISSION_LABELS, new Map());
    vi.spyOn(catalog, 'provides').mockImplementation(id => known.includes(id));
    const host: WsHost = {
        live: newLiveSession(),
        clients: new Set(),
        policy: { hostname: 'testhost', mdnsFqdn: 'gameslate-testhost.local', extraHosts: [] },
        store: new PlayerStore(tmp),
        packs: () => catalog,
        broadcast: msg => broadcastTo(host.clients, msg, false),
        sockets: new SocketCounts(),
        now: () => 0,
    };
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    server.on('connection', (ws, req) => {
        const as = new URL(req.url ?? '/', 'http://x').searchParams.get('as') ?? 'pc';
        handleWsConnection(host, ws, ASKERS[as] ?? PC_ASKER);
    });
    await new Promise(r => server.once('listening', r));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    /** A screen of the given kind, and what it is told. */
    const screen = async (as: string) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/?as=${as}`);
        const told: Array<Record<string, unknown>> = [];
        ws.on('message', (d: Buffer) =>
            told.push(ServerWsMessageSchema.parse(JSON.parse(d.toString('utf8')))),
        );
        await new Promise(r => ws.once('open', r));
        await vi.waitFor(() => expect(told.some(m => m.type === 'hello')).toBe(true));
        const sent = (type: string) => told.filter(m => m.type === type).length;
        return { ws, told, sent };
    };
    return { host, screen, close: () => server.close() };
}

describe('pins over the socket', () => {
    it('NETWORK-25, NETWORK-31: a note for a game no pack provides is not kept, and the sender is told which note, not the list', async () => {
        const s = await serve(['real-game']);
        const a = await s.screen('unpaired');
        try {
            a.ws.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: 'made-up',
                    pin: { ...note('x'), savedAt: 42 },
                }),
            );
            await vi.waitFor(() => expect(a.sent('ui:pinRefused')).toBe(1));
            expect(a.told.find(m => m.type === 'ui:pinRefused')).toMatchObject({
                gameId: 'made-up',
                pinId: 'x',
                savedAt: 42,
            });
            expect(a.sent('ui:customPins')).toBe(0);
            expect(s.host.store.customPins).toEqual({});
            a.ws.send(
                JSON.stringify({ type: 'pin:done', gameId: 'made-up', pinKey: 'k', done: true }),
            );
            await vi.waitFor(() => expect(a.sent('ui:completedPins')).toBe(1));
            expect(s.host.store.completedPins).toEqual({});
            a.ws.send(
                JSON.stringify({ type: 'pin:custom:upsert', gameId: 'real-game', pin: note('x') }),
            );
            await vi.waitFor(() =>
                expect(Object.keys(s.host.store.customPins)).toEqual(['real-game']),
            );
        } finally {
            a.ws.terminate();
            s.close();
        }
    });

    it('NETWORK-25: with the unpaired share full, a note from the PC and one from a paired device are kept, and an unpaired one is refused and answered', async () => {
        const games = Array.from({ length: 50 }, (_, i) => `game-${i}`);
        const s = await serve(games);
        s.host.store.customPins = Object.fromEntries(
            games.map((g, gi) => [
                g,
                Array.from({ length: UNPAIRED_PIN_LIMITS.custom / games.length }, (_, i) =>
                    note(`n${gi}-${i}`),
                ),
            ]),
        );
        const unpaired = await s.screen('unpaired');
        const pc = await s.screen('pc');
        const paired = await s.screen('paired');
        try {
            unpaired.ws.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: 'game-0',
                    pin: { ...note('u'), savedAt: 1 },
                }),
            );
            await vi.waitFor(() => expect(unpaired.sent('ui:pinRefused')).toBe(1));
            expect(unpaired.told.find(m => m.type === 'ui:pinRefused')).toMatchObject({
                gameId: 'game-0',
                pinId: 'u',
            });
            expect(unpaired.sent('ui:customPins')).toBe(0);
            expect(s.host.store.customPins['game-0']?.some(p => p.id === 'u')).toBe(false);
            pc.ws.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: 'game-0',
                    pin: note('pc-note'),
                }),
            );
            paired.ws.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: 'game-1',
                    pin: note('paired-note'),
                }),
            );
            await vi.waitFor(() => {
                expect(s.host.store.customPins['game-0']?.some(p => p.id === 'pc-note')).toBe(true);
                expect(s.host.store.customPins['game-1']?.some(p => p.id === 'paired-note')).toBe(
                    true,
                );
            });
        } finally {
            for (const c of [unpaired, pc, paired]) c.ws.terminate();
            s.close();
        }
    });

    it('NETWORK-31: a refused edit of a note the daemon holds is answered with the list, so the screen gets the kept note back', async () => {
        const s = await serve(['real-game']);
        s.host.store.customPins = { 'real-game': [note('held')] };
        const a = await s.screen('pc');
        try {
            /* a blank label is refused */
            a.ws.send(
                JSON.stringify({
                    type: 'pin:custom:upsert',
                    gameId: 'real-game',
                    pin: { ...note('held'), label: '  ' },
                }),
            );
            await vi.waitFor(() => expect(a.sent('ui:customPins')).toBe(1));
            expect(a.sent('ui:pinRefused')).toBe(0);
            expect(JSON.stringify(a.told.find(m => m.type === 'ui:customPins'))).toContain(
                '"id":"held"',
            );
        } finally {
            a.ws.terminate();
            s.close();
        }
    });

    it('NETWORK-31: a page that does not say it takes the id answer (an older page) is answered with the list', async () => {
        const s = await serve(['real-game']);
        const a = await s.screen('pc');
        try {
            /* no savedAt: this page would reject ui:pinRefused as unknown, and keep the note */
            a.ws.send(
                JSON.stringify({ type: 'pin:custom:upsert', gameId: 'made-up', pin: note('x') }),
            );
            await vi.waitFor(() => expect(a.sent('ui:customPins')).toBe(1));
            expect(a.sent('ui:pinRefused')).toBe(0);
            expect(s.host.store.customPins).toEqual({});
        } finally {
            a.ws.terminate();
            s.close();
        }
    });

    /* a screen skipped while over the line, now drained to 2 MiB: under the line, over CAUGHT_UP_BYTES */
    async function skippedScreen(s: Awaited<ReturnType<typeof serve>>) {
        const a = await s.screen('unpaired');
        const [server] = [...s.host.clients];
        if (server === undefined) throw new Error('no server-side socket');
        const queue = (value: number) =>
            Object.defineProperty(server, 'bufferedAmount', { value, configurable: true });
        queue(MAX_BUFFERED_BYTES + 1);
        broadcastTo(new Set([server]), { type: 'guides:changed' }, false, { now: () => 0 });
        queue(2 * 1024 * 1024);
        /* what the daemon wrote to this screen: counted as it is handled, not as it arrives */
        return { ...a, sends: vi.spyOn(server, 'send') };
    }
    const markDone = JSON.stringify({
        type: 'pin:done',
        gameId: 'real-game',
        pinKey: 'k',
        done: true,
    });

    it('NETWORK-26: a resync from a skipped screen is not answered', async () => {
        const s = await serve(['real-game']);
        /* a game is live, so a resync has a state to answer with */
        s.host.live.activeGameId = 'real-game';
        s.host.live.activeSchemaVersion = 2;
        s.host.live.currentState = {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: 0 },
            locationId: 'here',
            position: null,
            objectives: {},
            flags: {},
        };
        const a = await skippedScreen(s);
        const before = a.sends.mock.calls.length;
        try {
            a.ws.send(JSON.stringify({ type: 'resync' }));
            /* handled in order on the same socket: once the mark is stored, the resync was too */
            a.ws.send(markDone);
            await vi.waitFor(() => expect(s.host.store.completedPins).toHaveProperty('real-game'));
            expect(a.sends.mock.calls.length).toBe(before);
        } finally {
            a.ws.terminate();
            s.close();
        }
    });

    it('NETWORK-30: a refused mark is not answered to a skipped screen', async () => {
        const s = await serve(['real-game']);
        const a = await skippedScreen(s);
        const before = a.sends.mock.calls.length;
        try {
            a.ws.send(
                JSON.stringify({ type: 'pin:done', gameId: 'made-up', pinKey: 'k', done: true }),
            );
            a.ws.send(markDone);
            await vi.waitFor(() => expect(s.host.store.completedPins).toHaveProperty('real-game'));
            expect(s.host.store.completedPins).not.toHaveProperty('made-up');
            expect(a.sends.mock.calls.length).toBe(before);
        } finally {
            a.ws.terminate();
            s.close();
        }
    });

    it('NETWORK-30: a refused mark is answered with the marks that are kept', async () => {
        const s = await serve(['real-game']);
        const a = await s.screen('pc');
        try {
            a.ws.send(
                JSON.stringify({ type: 'pin:done', gameId: 'made-up', pinKey: 'k', done: true }),
            );
            await vi.waitFor(() => expect(a.sent('ui:completedPins')).toBe(1));
            expect(a.sent('ui:customPins')).toBe(0);
            expect(JSON.stringify(a.told.find(m => m.type === 'ui:completedPins'))).not.toContain(
                'made-up',
            );
        } finally {
            a.ws.terminate();
            s.close();
        }
    });

    it('NETWORK-26: a refused note is not answered to a skipped screen', async () => {
        const s = await serve(['real-game']);
        const a = await skippedScreen(s);
        const before = a.sends.mock.calls.length;
        try {
            a.ws.send(
                JSON.stringify({ type: 'pin:custom:upsert', gameId: 'made-up', pin: note('x') }),
            );
            a.ws.send(markDone);
            await vi.waitFor(() => expect(s.host.store.completedPins).toHaveProperty('real-game'));
            expect(s.host.store.customPins).toEqual({});
            expect(a.sends.mock.calls.length).toBe(before);
        } finally {
            a.ws.terminate();
            s.close();
        }
    });
});
