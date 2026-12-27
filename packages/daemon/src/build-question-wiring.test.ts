import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameSlateDaemon } from './server.js';
import { BUILD_ID, pluginListing } from './testing/consent.js';
import { emptyPluginControl } from './testing/plugin-control.js';

/* FIRSTRUN-12 over the real server: the route that writes "Not now" and what reads it (the page's
 * list, the start of a game) are one store, not two that agree only after a restart. */

let tmp = '';
let daemon: GameSlateDaemon;
beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bq-wiring-'));
    daemon = new GameSlateDaemon({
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
    await daemon.start();
});
afterEach(async () => {
    await daemon.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
});

const base = () => `http://127.0.0.1:${daemon.port}`;
const post = (body: object) =>
    fetch(`${base()}/api/build-question`, { method: 'POST', body: JSON.stringify(body) });
const declinedOf = async (): Promise<unknown> => {
    const listed: { plugins: { games: { id: string; build?: { declined: boolean } }[] }[] } =
        await (await fetch(`${base()}/api/plugins`)).json();
    return listed.plugins.flatMap(p => p.games).find(g => g.id === 'g')?.build?.declined;
};

describe('FIRSTRUN-12: one store for the answer', () => {
    it('FIRSTRUN-12: a Not now posted is what the page’s list says at once', async () => {
        expect(await declinedOf()).toBe(false);
        expect((await post({ gameId: 'g', pluginId: 'demo', declined: true })).status).toBe(200);
        expect(await declinedOf()).toBe(true);
    });

    it('FIRSTRUN-12: a game or plugin nothing offers is refused, not written', async () => {
        expect((await post({ gameId: 'nope', pluginId: 'demo', declined: true })).status).toBe(400);
        expect((await post({ gameId: 'g', pluginId: 'nope', declined: true })).status).toBe(400);
    });
});
