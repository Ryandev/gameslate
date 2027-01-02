import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ConsentStateSchema } from '../attach/consent-messages.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { newLiveSession } from '../live-session.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import type { Asker } from '../pairing/pairing.js';
import { PlayerStore } from '../player/player-store.js';
import { manifestOf } from '../testing/consent.js';
import { handleWsConnection, type WsHost } from './ws-session.js';
import { SocketCounts } from './ws-limits.js';

let tmp = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ws-consent-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/* what a screen of each kind is sent of one pending prompt */
async function promptSeenBy(asker: Asker) {
    const manifest = manifestOf({ id: 'a', builds: [{ id: 'b1', name: 'One' }] });
    const desk = new ConsentDesk({
        consents: new ReadingConsents(tmp, () => {}),
        blocks: new ReadingBlocks(tmp, () => {}),
        plugins: () => [{ manifest }],
        pc: () => null,
        exePathOf: () => ({ kind: 'gone' }),
        log: () => {},
        say: () => {},
        readable: () => {},
        unreadable: () => {},
    });
    desk.attached({
        gameId: 'g',
        program: 'g.elf',
        pid: 4123,
        buildId: 'b1',
        started: 'through-mabel',
    });
    const host: WsHost = {
        live: newLiveSession(),
        readingStopped: () => null,
        clients: new Set(),
        policy: { hostname: 'testhost', mdnsFqdn: 'mabel-testhost.local', extraHosts: [] },
        store: new PlayerStore(tmp),
        packs: () => new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        broadcast: () => {},
        consent: desk,
        sockets: new SocketCounts(),
    };
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    server.on('connection', ws => handleWsConnection(host, ws, asker));
    await new Promise(r => server.once('listening', r));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const client = new WebSocket(`ws://127.0.0.1:${port}/`);
    const seen = await new Promise<ReturnType<typeof ConsentStateSchema.parse>>(resolve => {
        client.on('message', (d: Buffer) => {
            const parsed = ConsentStateSchema.safeParse(JSON.parse(d.toString('utf8')));
            if (parsed.success) resolve(parsed.data);
        });
    });
    client.close();
    server.close();
    return seen.prompts[0];
}

describe('what each screen is shown of the prompt (SETTINGS-107)', () => {
    it('SETTINGS-107: a paired device or the PC may answer; any other screen sees the question without buttons', async () => {
        const device = { kind: 'pc' } as const;
        expect(await promptSeenBy(device)).toMatchObject({ canAnswer: true });
        expect(await promptSeenBy({ kind: 'unpaired' })).toMatchObject({ canAnswer: false });
    });
});
