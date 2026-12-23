import fs from 'node:fs';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { newLiveSession } from '../live-session.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { PlayerStore } from '../player/player-store.js';
import { broadcastTo, handleWsConnection, type WsHost } from './ws-session.js';
import { MAX_BUFFERED_BYTES, OVER_THE_LINE_GRACE_MS, SocketCounts } from './ws-limits.js';

/* the parts of a screen's socket that broadcastTo reads */
function screen(bufferedAmount: number) {
    const ws = {
        readyState: WebSocket.OPEN,
        bufferedAmount,
        send: vi.fn(),
        terminate: vi.fn(),
    };
    return { ws, socket: ws as unknown as WebSocket };
}
const MSG = { type: 'guides:changed' } as const;

describe('broadcastTo', () => {
    it('NETWORK-24: a screen still over MAX_BUFFERED_BYTES a grace later is cut off; until then it is sent nothing', () => {
        let nowMs = 1_000;
        const slow = screen(MAX_BUFFERED_BYTES + 1);
        const fine = screen(1000);
        const clients = new Set([slow.socket, fine.socket]);
        broadcastTo(clients, MSG, false, () => nowMs);
        expect(slow.ws.terminate).not.toHaveBeenCalled();
        expect(slow.ws.send).not.toHaveBeenCalled();
        nowMs += OVER_THE_LINE_GRACE_MS - 1;
        broadcastTo(clients, MSG, false, () => nowMs);
        expect(slow.ws.terminate).not.toHaveBeenCalled();
        nowMs += 1;
        broadcastTo(clients, MSG, false, () => nowMs);
        expect(slow.ws.terminate).toHaveBeenCalledOnce();
        expect(slow.ws.send).not.toHaveBeenCalled();
        expect(fine.ws.send).toHaveBeenCalledTimes(3);
        expect(fine.ws.terminate).not.toHaveBeenCalled();
    });

    it('NETWORK-24: a screen that is over the line only while its welcome drains is not cut off, and is sent to again', () => {
        let nowMs = 1_000;
        const reading = screen(MAX_BUFFERED_BYTES * 2);
        const clients = new Set([reading.socket]);
        broadcastTo(clients, MSG, false, () => nowMs);
        reading.ws.bufferedAmount = 10;
        nowMs += 2_000;
        broadcastTo(clients, MSG, false, () => nowMs);
        expect(reading.ws.send).toHaveBeenCalledOnce();
        /* over again later starts a new grace: it is not cut by the first one */
        reading.ws.bufferedAmount = MAX_BUFFERED_BYTES + 1;
        nowMs += OVER_THE_LINE_GRACE_MS;
        broadcastTo(clients, MSG, false, () => nowMs);
        expect(reading.ws.terminate).not.toHaveBeenCalled();
    });

    it('NETWORK-24: a screen exactly at the line is still sent to', () => {
        const edge = screen(MAX_BUFFERED_BYTES);
        broadcastTo(new Set([edge.socket]), MSG, false);
        expect(edge.ws.send).toHaveBeenCalledOnce();
    });

    it('H7: a position frame is dropped for a screen that is behind, which stays connected', () => {
        const behind = screen(40_000);
        broadcastTo(new Set([behind.socket]), MSG, true);
        expect(behind.ws.send).not.toHaveBeenCalled();
        expect(behind.ws.terminate).not.toHaveBeenCalled();
    });
});

describe('real sockets', () => {
    let tmp = '';
    beforeEach(() => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ws-queue-'));
    });
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    /* a daemon's session wiring over a plain ws server; `broadcast` is the daemon's own */
    async function serve(prepare: (host: WsHost) => void) {
        const host: WsHost = {
            live: newLiveSession(),
            clients: new Set(),
            policy: { hostname: 'testhost', mdnsFqdn: 'gameslate-testhost.local', extraHosts: [] },
            store: new PlayerStore(tmp),
            packs: () => new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
            broadcast: msg => broadcastTo(host.clients, msg, false),
            sockets: new SocketCounts(),
            /* a clock that never moves: the budget never refills, whatever the load */
            now: () => 0,
        };
        prepare(host);
        const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        server.on('connection', ws => handleWsConnection(host, ws, { kind: 'pc' }));
        await new Promise(r => server.once('listening', r));
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        return { host, port, close: () => server.close() };
    }

    it('NETWORK-24: a welcome bigger than the line survives a second screen being open', async () => {
        const s = await serve(host => {
            /* past the bounds a write allows, as an older file could hold: the welcome is over the line */
            host.store.customPins = {
                g: Array.from({ length: 6 }, (_, i) => ({
                    id: `n${i}`,
                    locationId: 'l',
                    layerId: 'y',
                    u: 0,
                    v: 0,
                    world: [0, 0, 0],
                    label: 'n',
                    note: 'x'.repeat(400),
                    createdAt: 0,
                })),
            };
            host.live.recentEvents.push(
                ...Array.from({ length: 1 }, () => ({
                    id: 'e',
                    gameId: 'g',
                    timestamp: 0,
                    kind: 'flag_triggered' as const,
                    key: 'k',
                    detail: 'x'.repeat(MAX_BUFFERED_BYTES * 2),
                })),
            );
        });
        const clients: WebSocket[] = [];
        try {
            const first = new WebSocket(`ws://127.0.0.1:${s.port}/`);
            clients.push(first);
            await new Promise(r => first.once('message', r));
            const second = new WebSocket(`ws://127.0.0.1:${s.port}/`);
            clients.push(second);
            let closed = false;
            second.on('close', () => (closed = true));
            const types: string[] = [];
            second.on('message', (d: Buffer) =>
                types.push(String(JSON.parse(d.toString('utf8')).type)),
            );
            /* the first screen is told a second one came (the heartbeat broadcast right after
             * its welcome), and the second reads its whole welcome */
            await vi.waitFor(() => expect(types).toContain('hello'), { timeout: 20_000 });
            expect(closed).toBe(false);
            expect(second.readyState).toBe(WebSocket.OPEN);
        } finally {
            for (const c of clients) c.terminate();
            s.close();
        }
    });

    it('NETWORK-24: resyncs asked of an unread socket do not queue past the line', async () => {
        const s = await serve(host => {
            host.live.activeGameId = 'g';
            host.live.activeSchemaVersion = 2;
            host.live.currentState = {
                phase: 'in_stage',
                provenance: { source: 'ram', asOf: 0 },
                locationId: 'here',
                position: null,
                objectives: {},
                flags: Object.fromEntries(
                    Array.from({ length: 4000 }, (_, i) => [`${'f'.repeat(90)}${i}`, true]),
                ),
            };
        });
        const client = new WebSocket(`ws://127.0.0.1:${s.port}/`);
        try {
            await new Promise(r => client.once('open', r));
            /* the page stops reading: its socket's buffers fill and the daemon's queue grows */
            const raw = (client as unknown as { _socket: net.Socket })._socket;
            raw.pause();
            await vi.waitFor(() => expect(s.host.clients.size).toBe(1));
            const [server] = [...s.host.clients];
            const ask = JSON.stringify({ type: 'resync' });
            for (let i = 0; i < 45; i++) client.send(ask);
            let peak = 0;
            await vi.waitFor(
                () => {
                    peak = Math.max(peak, server?.bufferedAmount ?? 0);
                    /* all 45 handled: 45 full states were asked for */
                    expect(server?.bufferedAmount ?? 0).toBeGreaterThan(MAX_BUFFERED_BYTES);
                },
                { timeout: 20_000 },
            );
            await new Promise(r => setTimeout(r, 500));
            expect(server?.bufferedAmount ?? 0).toBeLessThan(MAX_BUFFERED_BYTES * 1.5);
        } finally {
            client.terminate();
            s.close();
        }
    });
});
