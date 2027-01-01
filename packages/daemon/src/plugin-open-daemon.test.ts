import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { GamePack, GameState } from '@mabelguide/sdk';
import { NO_MISSION_LABELS } from './pack/mission-labels.js';
import { PackCatalog } from './pack/pack-views.js';
import { ReadingBlocks } from './attach/reading-blocks.js';
import { MabelDaemon } from './server.js';
import { BUILD_ID, pluginListing, writeAllow } from './testing/consent.js';
import { PluginNotOpen, SessionDoor } from './plugins/plugin-opener.js';
import { FakeOpener } from './testing/fake-opener.js';
import {
    loadRigPlugins,
    newRigRoot,
    openRigOver,
    rigViews,
    writeRigPlugin,
} from './testing/open-rig.js';
import { emptyPluginControl } from './testing/plugin-control.js';

/*
 * What opens a plugin in the daemon: a wrapped game's first accepted state, and nothing a page
 * sends (PLUGINLOAD-05, 19, 22). The opener is a fake that counts the plugins asked for.
 */

/* a real pack for the listed game, so its pages answer */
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
    describeState: () => [],
    ui: { statusStrip: () => ({ label: 'Hearts' }) },
};

let tmp = '';
let daemon: MabelDaemon;
let opener: FakeOpener;
let wrapper: net.Socket;

beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-open-d-'));
    daemon = new MabelDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        localAssetsDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    const control = emptyPluginControl(tmp, undefined, daemon.consent);
    control.setLoaded(pluginListing('g', [{ id: BUILD_ID, name: 'Build' }]));
    daemon.setPluginControl(control);
    daemon.setPacks(new PackCatalog([pack], [], NO_MISSION_LABELS, new Map()));
    opener = new FakeOpener();
    daemon.setPluginOpener(opener);
    await daemon.start();
    wrapper = net.createConnection(path.join(tmp, 's.sock'));
    await new Promise(r => wrapper.once('connect', r));
});
afterEach(async () => {
    wrapper.destroy();
    await daemon.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
});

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
const send = (msg: object) => wrapper.write(`${JSON.stringify(msg)}\n`);
const reading = {
    type: 'bridge:reading',
    gameId: 'g',
    program: 'g.elf',
    pid: 4123,
    buildId: BUILD_ID,
};
const stream = () => send({ type: 'bridge:state', gameId: 'g', state });
/* the daemon handles a line when it arrives: waits until it has taken what was sent */
const handled = () => new Promise(r => setTimeout(r, 50));

async function page(): Promise<WebSocket> {
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws`);
    await new Promise(r => ws.once('open', r));
    return ws;
}

describe('a page never opens a plugin', () => {
    it('PLUGINLOAD-22: 1,000 resyncs and 20 welcomes with the plugin closed open nothing', async () => {
        const first = await page();
        for (let i = 0; i < 1000; i++) first.send(JSON.stringify({ type: 'resync' }));
        const more = await Promise.all(Array.from({ length: 20 }, () => page()));
        await handled();
        expect(opener.asked).toEqual([]);
        for (const ws of [first, ...more]) ws.terminate();
    });

    /* every page the spec names, asked for the listed game with a real pack behind it: the pack's
     * own answer is 200, every page answers, and none opens anything */
    it('PLUGINLOAD-05, PLUGINLOAD-19: 1,000 asks across every page for a listed game with a real pack, and asks for an unlisted id, a path, the plugin’s own id and a file, open nothing', async () => {
        const base = `http://127.0.0.1:${daemon.port}`;
        const get = (path: string) => () => fetch(`${base}${path}`);
        const post = (path: string, body: object) => () =>
            fetch(`${base}${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
        /* the pack (Ref, the views and the strip come from it), the plugin list, Permissions and
         * Settings' answers, the disc search, a map build and what it left, problems */
        const pages: Array<[string, () => Promise<Response>]> = [
            ['/api/packs/g', get('/api/packs/g')],
            ['/api/plugins', get('/api/plugins')],
            ['/api/plugins/answers', get('/api/plugins/answers')],
            ['/api/disc', get('/api/disc')],
            ['/api/maps-built/g', get('/api/maps-built/g')],
            ['/api/jobs/start', post('/api/jobs/start', { gameId: 'g', folder: '/home/user/g' })],
        ];
        const statuses = new Map<string, number>();
        for (let batch = 0; batch < 20; batch++) {
            await Promise.all(
                Array.from({ length: 50 }, async (_, i) => {
                    const [path, ask] = pages[i % pages.length] ?? ['', get('/')];
                    statuses.set(path, (await ask()).status);
                }),
            );
        }
        /* each is a page that exists and answers (the build is refused: no such folder is
         * allowed), so "nothing opened" is not "nothing was asked" */
        expect(Object.fromEntries(statuses)).toEqual({
            '/api/packs/g': 200,
            '/api/plugins': 200,
            '/api/plugins/answers': 200,
            '/api/disc': 200,
            '/api/maps-built/g': 200,
            '/api/jobs/start': 409,
        });
        for (const odd of [
            '/api/packs/g/ui',
            '/api/packs/unlisted',
            '/api/packs/..',
            '/api/packs/%2e%2e%2fother',
            '/api/packs/demo',
            '/api/packs/manifest.json',
            '/api/plugins/demo',
            '/api/plugins/demo/live.js',
        ]) {
            await fetch(`${base}${odd}`);
        }
        expect(opener.asked).toEqual([]);
    });
});

describe('a wrapped game opens its plugin once, at its first accepted state', () => {
    it('PLUGINLOAD-22: a first state from a game with no answer opens nothing, and the first accepted one opens one', async () => {
        send(reading);
        stream();
        await handled();
        expect(opener.asked).toEqual([]);
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        stream();
        await handled();
        expect(opener.asked).toEqual(['demo']);
        for (let i = 0; i < 10; i++) stream();
        const ws = await page();
        for (let i = 0; i < 100; i++) ws.send(JSON.stringify({ type: 'resync' }));
        await handled();
        expect(opener.asked).toEqual(['demo']);
        ws.terminate();
    });

    it('PLUGINLOAD-22: a first state from a blocked game opens nothing', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        new ReadingBlocks(tmp, () => {}).setGame('g', true, true);
        daemon.consent.refresh();
        send(reading);
        stream();
        await handled();
        expect(opener.asked).toEqual([]);
    });

    it('PLUGINLOAD-11, PLUGINLOAD-22: the plugin is held while a wrapped game streams, and let go when it stops', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        send(reading);
        stream();
        await vi.waitFor(() => expect(opener.held).toBe(1));
        for (let i = 0; i < 5; i++) stream();
        await handled();
        expect(opener.held).toBe(1);
        send({ type: 'bridge:stopped', gameId: 'g' });
        await vi.waitFor(() => expect(opener.held).toBe(0));
    });

    it('PLUGINLOAD-06: a wrapped game that sends one state and stands still has its views once its plugin is open', async () => {
        const views = vi.fn((): string[] => {
            if (opener.held === 0) throw new PluginNotOpen('not yet');
            return ['three hearts'];
        });
        daemon.setPacks(
            new PackCatalog([{ ...pack, describeState: views }], [], NO_MISSION_LABELS, new Map()),
        );
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        const ws = await page();
        const facts: unknown[] = [];
        ws.on('message', (data: Buffer) => {
            const msg = JSON.parse(data.toString()) as { type: string; views?: { facts: unknown } };
            if (msg.type === 'pack:views') facts.push(msg.views?.facts);
        });
        send(reading);
        stream();
        await vi.waitFor(() => expect(facts).toEqual([['three hearts']]));
        expect(opener.asked).toEqual(['demo']);
        ws.terminate();
    });

    it('PLUGINLOAD-38: a wrapped game whose first open failed is still held, and has its views once the plugin opens', async () => {
        const root = newRigRoot();
        writeRigPlugin(root, { id: 'demo', game: 'g', code: { views: rigViews('ready') } });
        const door = new SessionDoor();
        const loaded = await loadRigPlugins(root, undefined, door);
        const rig = openRigOver(() => loaded);
        door.bind(rig.opener);
        daemon.setPluginOpener(rig.opener);
        daemon.setPacks(new PackCatalog(loaded.packs, [], NO_MISSION_LABELS, new Map()));
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        const ws = await page();
        const facts: string[] = [];
        ws.on('message', (data: Buffer) => {
            const msg = JSON.parse(data.toString()) as { type: string; views?: { facts: unknown } };
            if (msg.type === 'pack:views') facts.push(JSON.stringify(msg.views?.facts));
        });
        const manifest = path.join(root, 'demo', 'manifest.json');
        fs.renameSync(manifest, `${manifest}.away`);
        send(reading);
        stream();
        await vi.waitFor(() => expect(rig.lines.join()).toContain('demo'));
        fs.renameSync(`${manifest}.away`, manifest);
        stream();
        await handled();
        /* not before the wait is over; the one engine is the open's that failed */
        expect(rig.engines).toHaveLength(1);
        rig.clock.advance(31_000);
        /* the game goes on and sends its states, as a running one does */
        await vi.waitFor(() => {
            send({
                type: 'bridge:state',
                gameId: 'g',
                state: { ...state, counters: { hearts: facts.length + rig.opener.opens } },
            });
            expect(facts.join()).toContain('ready');
        });
        expect(rig.engines).toHaveLength(2);
        /* let go with the game */
        send({ type: 'bridge:stopped', gameId: 'g' });
        await handled();
        rig.clock.advance(31_000);
        expect(rig.opener.stateOf('demo')).toBe('described');
        ws.terminate();
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('GAMECODE-19: the first state of a wrapped game asks for its plugin with the game named', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        send(reading);
        stream();
        await vi.waitFor(() => expect(opener.asked).toEqual(['demo']));
        expect(opener.askedGames).toEqual(['g']);
    });

    it('PLUGINLOAD-22: a game that stopped and started again opens its plugin again', async () => {
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        send(reading);
        stream();
        await vi.waitFor(() => expect(opener.asked).toEqual(['demo']));
        send({ type: 'bridge:stopped', gameId: 'g' });
        await handled();
        send(reading);
        stream();
        await vi.waitFor(() => expect(opener.asked).toEqual(['demo', 'demo']));
    });

    it('PLUGINLOAD-11, PLUGINLOAD-22: a game that stops and starts again before the first open ends leaves no hold behind', async () => {
        const gates: Array<() => void> = [];
        let held = 0;
        const holdWhileRead = () => {
            held++;
            let released = false;
            return () => {
                if (released) return;
                released = true;
                held--;
            };
        };
        daemon.setPluginOpener({
            holdWhileRead,
            open: pluginId =>
                new Promise(resolve => {
                    gates.push(() => {
                        resolve({
                            success: true,
                            kind: 'opened',
                            value: { pluginId, hold: holdWhileRead },
                        });
                    });
                }),
        });
        writeAllow(tmp, 'g', [BUILD_ID]);
        daemon.consent.refresh();
        send(reading);
        stream();
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        send({ type: 'bridge:stopped', gameId: 'g' });
        await handled();
        send(reading);
        stream();
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        for (const open of gates) open();
        await handled();
        /* only the ask that is still wanted holds */
        expect(held).toBe(1);
        send({ type: 'bridge:stopped', gameId: 'g' });
        await vi.waitFor(() => expect(held).toBe(0));
    });
});
