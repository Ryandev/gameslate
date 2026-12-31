import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { GameState } from '@mabelguide/sdk';
import { ReadingBlocks } from './attach/reading-blocks.js';
import { MabelDaemon } from './server.js';
import { BUILD_ID, pluginListing, writeAllow } from './testing/consent.js';
import { FakeOpener } from './testing/fake-opener.js';
import { emptyPluginControl } from './testing/plugin-control.js';

/*
 * What opens a plugin in the daemon: a wrapped game's first accepted state, and nothing a page
 * sends (PLUGINLOAD-05, 19, 22). The opener is a fake that counts the plugins asked for.
 */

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

    it('PLUGINLOAD-05, PLUGINLOAD-19: 1,000 asks for a listed game, and asks for an unlisted id, a path, the plugin’s own id and a file, open nothing', async () => {
        const base = `http://127.0.0.1:${daemon.port}`;
        const asked = ['/api/packs/g', '/api/plugins', '/api/packs/g/ui'];
        for (let batch = 0; batch < 20; batch++) {
            await Promise.all(
                Array.from({ length: 50 }, (_, i) => fetch(`${base}${asked[i % asked.length]}`)),
            );
        }
        for (const odd of [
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
});
