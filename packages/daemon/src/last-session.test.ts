import fs from 'node:fs';
import { BUILD_ID, wireAllowed } from './testing/consent.js';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { deadlineIn } from '@gameslate/sources';
import {
    ServerWsMessageSchema,
    type GamePack,
    type GameState,
    type ServerWsMessage,
} from '@gameslate/sdk';
import { NO_MISSION_LABELS } from './pack/mission-labels.js';
import { PackCatalog, type PackProvider } from './pack/pack-views.js';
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
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    daemon.setPacks(packs);
    await daemon.start();
    const port = daemon.port;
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

    it("is recorded with the daemon's own build for a state it read", () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-session-'));
        const daemon = idleDaemon(catalogFrom({ id: 'p', version: '2.0.0' }));
        daemon.ingestGameState('g', 2, ['location'], { ...state, counters: { gold: 1 } });
        daemon.ingestGameStopped('g');
        expect(savedFile()).toMatchObject({ gameId: 'g', plugin: { id: 'p', version: '2.0.0' } });
    });

    it("is kept under the build a launch wrapper says read it, not the daemon's", async () => {
        /* the game started under p 1.0.0's wrapper; then a deploy loaded 2.0.0 in the daemon (its
         * live views of the older state fail meanwhile, logged) */
        vi.spyOn(console, 'error').mockImplementation(() => {});
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-session-'));
        const daemon = idleDaemon(catalogFrom({ id: 'p', version: '2.0.0' }));
        await daemon.start();
        try {
            const wrapper = net.createConnection(path.join(tmp, 's.sock'));
            await new Promise(r => wrapper.once('connect', r));
            const send = (msg: object) => wrapper.write(JSON.stringify(msg) + '\n');
            send({
                type: 'bridge:reading',
                gameId: 'g',
                program: 'x',
                pid: 4123,
                buildId: BUILD_ID,
            });
            send({
                type: 'bridge:state',
                gameId: 'g',
                plugin: { id: 'p', version: '1.0.0' },
                state,
            });
            send({ type: 'bridge:stopped', gameId: 'g' });
            await until(() => daemon.activeGame() === null && fs.existsSync(sessionFile()));
            wrapper.end();
        } finally {
            await daemon.stop();
        }
        expect(savedFile()).toMatchObject({ plugin: { id: 'p', version: '1.0.0' } });
        const frames = await welcomeFrames(catalogFrom({ id: 'p', version: '2.0.0' }));
        expect(frames.find(f => f.type === 'hello')).toMatchObject({ lastSession: null });
        expect(frames.filter(f => f.type === 'pack:views')).toEqual([]);
    });

    it('is forgotten, said once, while a game no session can be kept of streams', () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-session-'));
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const daemon = idleDaemon(catalogFrom({ id: 'p', version: '2.0.0' }));
        daemon.ingestGameState('g', 2, ['location'], { ...state, counters: { gold: 1 } });
        daemon.ingestGameStopped('g');
        expect(fs.existsSync(sessionFile())).toBe(true);
        /* game h has no pack: g is no longer the last game played */
        daemon.ingestGameState('h', 2, ['location'], state);
        daemon.ingestGameState('h', 2, ['location'], { ...state, locationId: 'town' });
        daemon.ingestGameStopped('h');
        expect(fs.existsSync(sessionFile())).toBe(false);
        expect(err.mock.calls.map(c => String(c[0]))).toEqual([
            '[gameslate] Not keeping the session: no loaded plugin provides h',
        ]);
    });

    it("is forgotten while an older wrapper, which doesn't say its build, streams", async () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-last-session-'));
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const daemon = idleDaemon(catalogFrom({ id: 'p', version: '2.0.0' }));
        daemon.ingestGameState('g', 2, ['location'], { ...state, counters: { gold: 1 } });
        daemon.ingestGameStopped('g');
        expect(fs.existsSync(sessionFile())).toBe(true);
        await daemon.start();
        try {
            const wrapper = net.createConnection(path.join(tmp, 's.sock'));
            await new Promise(r => wrapper.once('connect', r));
            const reading = {
                type: 'bridge:reading',
                gameId: 'g',
                program: 'x',
                pid: 4123,
                buildId: BUILD_ID,
            };
            wrapper.write(JSON.stringify(reading) + '\n');
            wrapper.write(JSON.stringify({ type: 'bridge:state', gameId: 'g', state }) + '\n');
            await until(() => !fs.existsSync(sessionFile()));
            wrapper.end();
        } finally {
            await daemon.stop();
        }
        expect(err.mock.calls.map(c => String(c[0]))).toContain(
            "[gameslate] Not keeping the session: g's launch wrapper doesn't say which plugin build reads it",
        );
    });
});

const sessionFile = () => path.join(tmp, 'last-session.json');
const savedFile = (): unknown => JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));

function idleDaemon(packs: PackCatalog): GameSlateDaemon {
    const daemon = new GameSlateDaemon({
        /* nothing connects to it: the system's free port, never one a parallel test drew
         * (server-access.test.ts draws from 17310-18809, and on 2026-12-10 took this one) */
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    daemon.setPacks(packs);
    wireAllowed(daemon, tmp);
    return daemon;
}

/* waits for the condition itself; the deadline only bounds one that never comes */
async function until(done: () => boolean): Promise<void> {
    const passed = deadlineIn(5000);
    while (!done()) {
        if (passed()) throw new Error('condition never held');
        await new Promise(r => setTimeout(r, 5));
    }
}
