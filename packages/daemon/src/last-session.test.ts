import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import {
    ServerWsMessageSchema,
    type GamePack,
    type GameState,
    type ServerWsMessage,
} from '@gameslate/sdk';
import { NO_MISSION_LABELS } from './mission-labels.js';
import { PackCatalog, type PackProvider } from './pack-views.js';
import { GameSlateDaemon } from './server.js';

/*
 * A saved session is replayed to screens only through the plugin build that read it. On
 * 2026-12-08 a state saved by an older build (no `gold` counter) went through the new build's
 * pack, whose describeState rightly threw, and the screens evaluated its conditions too.
 */

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'field',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters: { hearts: 3 },
};

/* like the real pack: this build's states always carry gold, so its code relies on it */
const pack: GamePack = {
    id: 'g',
    title: 'Game',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
    describeState: s => {
        const gold = s.counters?.gold;
        if (gold === undefined) throw new Error('a stage has hearts and gold');
        return [`${gold} gold`];
    },
};

const catalogFrom = (provider: PackProvider) =>
    new PackCatalog([pack], [], NO_MISSION_LABELS, new Map([['g', provider]]));

let tmp = '';
function savedSession(saved: object): void {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-session-'));
    fs.writeFileSync(
        path.join(tmp, 'last-session.json'),
        JSON.stringify({ gameId: 'g', state, updatedAt: 1, ...saved }),
    );
}

/** What a screen connecting to an idle daemon gets before the heartbeat a second screen
 * triggers: the welcome (hello, and any views) is all sent before it. */
async function welcomeFrames(packs: PackCatalog): Promise<ServerWsMessage[]> {
    const port = 17300 + Math.floor(Math.random() * 400);
    const daemon = new GameSlateDaemon({
        port,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
    });
    daemon.setPacks(packs);
    await daemon.start();
    const sockets: WebSocket[] = [];
    try {
        const frames: ServerWsMessage[] = [];
        const first = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        sockets.push(first);
        const heartbeat = new Promise<void>(resolve => {
            first.on('message', (d: Buffer) => {
                const msg = ServerWsMessageSchema.parse(JSON.parse(d.toString('utf8')));
                if (msg.type === 'heartbeat') resolve();
                else frames.push(msg);
                if (msg.type === 'hello') {
                    sockets.push(new WebSocket(`ws://127.0.0.1:${port}/ws`));
                }
            });
        });
        await heartbeat;
        return frames;
    } finally {
        for (const ws of sockets) ws.close();
        await daemon.stop();
    }
}

describe('the last session on an idle daemon', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('is not sent, nor its views computed, when another build of its plugin saved it', async () => {
        savedSession({ plugin: { id: 'p', version: '1.0.0' } });
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const frames = await welcomeFrames(catalogFrom({ id: 'p', version: '2.0.0' }));
        const hello = frames.find(f => f.type === 'hello');
        expect(hello).toMatchObject({ type: 'hello', lastSession: null });
        expect(frames.filter(f => f.type === 'pack:views')).toEqual([]);
        const logged = err.mock.calls.map(c => String(c[0]));
        expect(logged.filter(l => l.includes('views failed'))).toEqual([]);
        expect(logged).toContain(
            '[gameslate] Not showing the last session: g was saved by p 1.0.0, but p 2.0.0 is loaded',
        );
    });

    it('is not sent when no loaded plugin provides its game', async () => {
        savedSession({ plugin: { id: 'p', version: '1.0.0' } });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const frames = await welcomeFrames(new PackCatalog([], [], NO_MISSION_LABELS, new Map()));
        expect(frames.find(f => f.type === 'hello')).toMatchObject({ lastSession: null });
    });

    it('is not sent when the file predates the plugin record (and says so once)', async () => {
        savedSession({});
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const frames = await welcomeFrames(catalogFrom({ id: 'p', version: '1.0.0' }));
        expect(frames.find(f => f.type === 'hello')).toMatchObject({ lastSession: null });
        expect(warn.mock.calls.map(c => String(c[0]))).toEqual([
            expect.stringMatching(/Ignoring .*last-session\.json: plugin: Required/),
        ]);
    });

    it('is sent, with its views, when the build that saved it is loaded', async () => {
        savedSession({
            plugin: { id: 'p', version: '2.0.0' },
            state: { ...state, counters: { hearts: 3, gold: 7 } },
        });
        const frames = await welcomeFrames(catalogFrom({ id: 'p', version: '2.0.0' }));
        expect(frames.find(f => f.type === 'hello')).toMatchObject({
            lastSession: { gameId: 'g', state: { counters: { gold: 7 } } },
        });
        expect(frames.find(f => f.type === 'pack:views')).toMatchObject({
            gameId: 'g',
            views: { facts: ['7 gold'] },
        });
    });

    it('is recorded with the plugin build that read it', () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-session-'));
        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: path.join(tmp, 's.sock'),
        });
        daemon.setPacks(catalogFrom({ id: 'p', version: '2.0.0' }));
        daemon.ingestGameState('g', 2, ['location'], {
            ...state,
            counters: { hearts: 3, gold: 1 },
        });
        daemon.ingestGameStopped('g');
        const saved: unknown = JSON.parse(
            fs.readFileSync(path.join(tmp, 'last-session.json'), 'utf8'),
        );
        expect(saved).toMatchObject({ gameId: 'g', plugin: { id: 'p', version: '2.0.0' } });
    });
});
