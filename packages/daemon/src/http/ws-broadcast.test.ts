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
import { broadcastTo, handleWsConnection, sendWelcome, type WsHost } from './ws-session.js';
import {
    CAUGHT_UP_BYTES,
    MAX_BUFFERED_BYTES,
    OVER_THE_LINE_GRACE_MS,
    OVER_THE_LINE_LIMIT_MS,
    PROGRESS_BYTES,
    PROGRESS_CHECK_MS,
    SocketCounts,
} from './ws-limits.js';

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
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        expect(slow.ws.terminate).not.toHaveBeenCalled();
        expect(slow.ws.send).not.toHaveBeenCalled();
        nowMs += OVER_THE_LINE_GRACE_MS - 1;
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        expect(slow.ws.terminate).not.toHaveBeenCalled();
        nowMs += 1;
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        expect(slow.ws.terminate).toHaveBeenCalledOnce();
        expect(slow.ws.send).not.toHaveBeenCalled();
        expect(fine.ws.send).toHaveBeenCalledTimes(3);
        expect(fine.ws.terminate).not.toHaveBeenCalled();
    });

    it('NETWORK-24: a screen that is over the line only while its welcome drains is not cut off, and is sent to again', () => {
        let nowMs = 1_000;
        const reading = screen(MAX_BUFFERED_BYTES * 2);
        const clients = new Set([reading.socket]);
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        reading.ws.bufferedAmount = 10;
        nowMs += 2_000;
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        expect(reading.ws.send).toHaveBeenCalledOnce();
        /* over again later starts a new grace: it is not cut by the first one */
        reading.ws.bufferedAmount = MAX_BUFFERED_BYTES + 1;
        nowMs += OVER_THE_LINE_GRACE_MS;
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        expect(reading.ws.terminate).not.toHaveBeenCalled();
    });

    it('NETWORK-24: a screen that was skipped while over the line is caught up when it is back under it, not left out of date', () => {
        let nowMs = 1_000;
        const lagging = screen(MAX_BUFFERED_BYTES + 1);
        const clients = new Set([lagging.socket]);
        const catchUp = vi.fn();
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(catchUp).not.toHaveBeenCalled();
        lagging.ws.bufferedAmount = 5;
        nowMs += 2_000;
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(catchUp).toHaveBeenCalledExactlyOnceWith(lagging.socket);
        /* the catch-up is newer than the message: it isn't sent after it, and it isn't asked twice */
        expect(lagging.ws.send).not.toHaveBeenCalled();
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(catchUp).toHaveBeenCalledOnce();
        expect(lagging.ws.send).toHaveBeenCalledOnce();
    });

    it('NETWORK-26: a skipped screen just under the line is not welcomed yet, and its grace runs on from when it was first over', () => {
        let nowMs = 1_000;
        const slow = screen(MAX_BUFFERED_BYTES + 1);
        const clients = new Set([slow.socket]);
        const catchUp = vi.fn();
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        /* just under the line: a welcome would put it back over, so it waits */
        slow.ws.bufferedAmount = MAX_BUFFERED_BYTES - 1;
        nowMs += OVER_THE_LINE_GRACE_MS - 1;
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(catchUp).not.toHaveBeenCalled();
        expect(slow.ws.send).not.toHaveBeenCalled();
        expect(slow.ws.terminate).not.toHaveBeenCalled();
        /* still not drained a grace after it was first over: cut off, not welcomed in a loop */
        nowMs += 1;
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(slow.ws.terminate).toHaveBeenCalledOnce();
        expect(catchUp).not.toHaveBeenCalled();
    });

    it('NETWORK-26: a skipped screen is welcomed once its queue is down to CAUGHT_UP_BYTES', () => {
        let nowMs = 1_000;
        const slow = screen(MAX_BUFFERED_BYTES + 1);
        const clients = new Set([slow.socket]);
        const catchUp = vi.fn();
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        slow.ws.bufferedAmount = CAUGHT_UP_BYTES + 1;
        nowMs += 1_000;
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(catchUp).not.toHaveBeenCalled();
        slow.ws.bufferedAmount = CAUGHT_UP_BYTES;
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(catchUp).toHaveBeenCalledExactlyOnceWith(slow.socket);
        /* the welcome put it over the line again: a new grace, and no second welcome meanwhile */
        slow.ws.bufferedAmount = MAX_BUFFERED_BYTES + 1;
        nowMs += OVER_THE_LINE_GRACE_MS;
        broadcastTo(clients, MSG, false, { now: () => nowMs, catchUp });
        expect(slow.ws.terminate).not.toHaveBeenCalled();
    });

    it('NETWORK-42, NETWORK-43: a screen draining steadily is not cut at the grace, but is cut at the overall limit', () => {
        let nowMs = 1_000;
        const first = nowMs;
        const reading = screen(MAX_BUFFERED_BYTES + 1);
        const clients = new Set([reading.socket]);
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        /* 100 KiB a second (0.8 Mbit/s) is well over the progress bar; 4 MiB takes 41 s to drain */
        const cutAt: number[] = [];
        while (nowMs - first < OVER_THE_LINE_LIMIT_MS) {
            nowMs += PROGRESS_CHECK_MS;
            reading.ws.bufferedAmount -= 100 * 1024;
            broadcastTo(clients, MSG, false, { now: () => nowMs });
            if (reading.ws.terminate.mock.calls.length > cutAt.length) cutAt.push(nowMs - first);
        }
        expect(cutAt).toEqual([OVER_THE_LINE_LIMIT_MS]);
        expect(reading.ws.send).not.toHaveBeenCalled();
    });

    it('NETWORK-42: a screen draining less than PROGRESS_BYTES a check is still cut at the old grace', () => {
        let nowMs = 1_000;
        const trickle = screen(MAX_BUFFERED_BYTES + 1);
        const clients = new Set([trickle.socket]);
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        for (let i = 0; i < OVER_THE_LINE_GRACE_MS / PROGRESS_CHECK_MS; i++) {
            expect(trickle.ws.terminate).not.toHaveBeenCalled();
            nowMs += PROGRESS_CHECK_MS;
            trickle.ws.bufferedAmount -= PROGRESS_BYTES - 1;
            broadcastTo(clients, MSG, false, { now: () => nowMs });
        }
        expect(trickle.ws.terminate).toHaveBeenCalledOnce();
    });

    it('NETWORK-42: a screen whose queue grows while the daemon queues more is not given progress for it', () => {
        let nowMs = 1_000;
        const growing = screen(MAX_BUFFERED_BYTES + 1);
        const clients = new Set([growing.socket]);
        broadcastTo(clients, MSG, false, { now: () => nowMs });
        for (let i = 0; i < OVER_THE_LINE_GRACE_MS / PROGRESS_CHECK_MS; i++) {
            nowMs += PROGRESS_CHECK_MS;
            growing.ws.bufferedAmount += 1024;
            broadcastTo(clients, MSG, false, { now: () => nowMs });
        }
        expect(growing.ws.terminate).toHaveBeenCalledOnce();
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
            readingStopped: () => null,
            clients: new Set(),
            policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
            store: new PlayerStore(tmp),
            packs: () => new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
            broadcast: msg =>
                broadcastTo(host.clients, msg, false, { catchUp: ws => sendWelcome(host, ws) }),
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
            /* it missed the heartbeat sent while its welcome was queued: the next message finds it
             * back under the line, and it is welcomed again rather than left out of date */
            await vi.waitFor(
                () => {
                    s.host.broadcast({ type: 'guides:changed' });
                    expect(types.filter(t => t === 'hello').length).toBeGreaterThan(1);
                },
                { timeout: 20_000 },
            );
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
                    Array.from({ length: 12_000 }, (_, i) => [`${'f'.repeat(90)}${i}`, true]),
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
            if (server === undefined) throw new Error('no server-side socket');
            /* the most the daemon's queue for this screen held, seen as it grows */
            let peak = 0;
            const watch = setInterval(() => (peak = Math.max(peak, server.bufferedAmount)), 2);
            let handled = 0;
            server.on('message', () => (handled += 1));
            const ask = JSON.stringify({ type: 'resync' });
            for (let i = 0; i < 45; i++) client.send(ask);
            await vi.waitFor(() => expect(handled).toBe(45), { timeout: 20_000 });
            clearInterval(watch);
            peak = Math.max(peak, server.bufferedAmount);
            /* the queue got over the line (the test saw what it is about), and no further than one
             * more state: without the check it holds all 45 */
            expect(peak).toBeGreaterThan(MAX_BUFFERED_BYTES);
            expect(peak).toBeLessThan(MAX_BUFFERED_BYTES * 1.5);
        } finally {
            client.terminate();
            s.close();
        }
    });
});
