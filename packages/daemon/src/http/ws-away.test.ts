import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { newLiveSession } from '../live-session.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import type { Asker } from '../pairing/pairing.js';
import { PlayerStore } from '../player/player-store.js';
import { handleWsConnection, type WsHost } from './ws-session.js';
import { SocketCounts } from './ws-limits.js';

/* The screens that are not on the PC, told in every hello and heartbeat (FIRSTRUN-08), and
 * whether other devices may connect (FIRSTRUN-06). */

let tmp = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ws-away-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

interface Told {
    type: string;
    connectedClients?: number;
    screensAway?: number;
    networkOn?: boolean;
}

async function screens(askers: Asker[], networkOn: boolean) {
    const host: WsHost = {
        live: newLiveSession(),
        readingStopped: () => null,
        clients: new Set(),
        policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
        store: new PlayerStore(tmp),
        packs: () => new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        broadcast: msg => {
            for (const ws of host.clients) ws.send(JSON.stringify(msg));
        },
        networkOn: () => networkOn,
        sockets: new SocketCounts(),
    };
    const next = askers.values();
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    server.on('connection', ws => {
        const asker = next.next().value;
        if (asker) handleWsConnection(host, ws, asker);
    });
    await new Promise(r => server.once('listening', r));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const clients: WebSocket[] = [];
    let last: Told | null = null;
    for (const [i] of askers.entries()) {
        const client = new WebSocket(`ws://127.0.0.1:${port}/`);
        client.on('message', (d: Buffer) => {
            const msg: Told = JSON.parse(d.toString('utf8'));
            if (i === 0 && (msg.type === 'hello' || msg.type === 'heartbeat')) last = msg;
        });
        await new Promise(r => client.once('open', r));
        clients.push(client);
        await new Promise(r => setTimeout(r, 60));
    }
    const told = last;
    return {
        told: () => told,
        latest: () => last,
        close: async (i: number) => {
            clients[i]?.close();
            await new Promise(r => setTimeout(r, 80));
        },
        end: () => {
            for (const c of clients) c.close();
            server.close();
        },
    };
}

describe('the screens away from the PC (FIRSTRUN-08)', () => {
    it('FIRSTRUN-08: a second tab on the PC is not a device, and a device that is paired or not is', async () => {
        const s = await screens([{ kind: 'pc' }, { kind: 'pc' }, { kind: 'unpaired' }], true);
        expect(s.latest()).toMatchObject({ connectedClients: 3, screensAway: 1 });
        s.end();
    });

    it('FIRSTRUN-08: it falls when the device leaves, and is told at once with the heartbeat', async () => {
        const s = await screens([{ kind: 'pc' }, { kind: 'unpaired' }], true);
        expect(s.latest()).toMatchObject({ screensAway: 1 });
        await s.close(1);
        expect(s.latest()).toMatchObject({ type: 'heartbeat', screensAway: 0 });
        s.end();
    });

    it('FIRSTRUN-06: whether other devices may connect rides on the same messages', async () => {
        const on = await screens([{ kind: 'pc' }], true);
        expect(on.latest()).toMatchObject({ type: 'hello', networkOn: true });
        on.end();
        const off = await screens([{ kind: 'pc' }], false);
        expect(off.latest()).toMatchObject({ networkOn: false });
        off.end();
    });
});
