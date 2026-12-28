import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { deadlineIn } from '@gameslate/sources';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameState } from '@gameslate/sdk';
import { GameSlateDaemon } from './server.js';
import { pluginListing, writeAllow } from './testing/consent.js';
import { emptyPluginControl } from './testing/plugin-control.js';

/* Two copies of one game under two launch wrappers: a state is read under the answer for the
 * program its own wrapper opened (SETTINGS-666), whichever copy was opened last. */

const ALLOWED = 'abc';
const UNANSWERED = 'def';

let tmp = '';
let daemon: GameSlateDaemon;
let heard = 0;
const wrappers: net.Socket[] = [];
beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-two-copies-'));
    heard = 0;
    daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        localAssetsDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    writeAllow(tmp, 'g', [ALLOWED], [ALLOWED, UNANSWERED]);
    const control = emptyPluginControl(tmp, undefined, daemon.consent);
    control.setLoaded(
        pluginListing('g', [
            { id: ALLOWED, name: 'Linux build' },
            { id: UNANSWERED, name: 'Other build' },
        ]),
    );
    daemon.setPluginControl(control);
    daemon.onWrapperMessage(() => heard++);
    await daemon.start();
});
afterEach(async () => {
    for (const w of wrappers.splice(0)) w.destroy();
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

async function wrapper(): Promise<(msg: object) => void> {
    const conn = net.createConnection(path.join(tmp, 's.sock'));
    wrappers.push(conn);
    await new Promise(r => conn.once('connect', r));
    return msg => conn.write(`${JSON.stringify(msg)}\n`);
}
const opened = (buildId: string, pid: number) => ({
    type: 'bridge:reading',
    gameId: 'g',
    program: 'g.elf',
    pid,
    buildId,
});
const streamed = { type: 'bridge:state', gameId: 'g', state };

async function until(done: () => boolean): Promise<void> {
    const passed = deadlineIn(10_000);
    while (!done()) {
        if (passed()) throw new Error('condition never held');
        await new Promise(r => setTimeout(r, 5));
    }
}

describe('two copies of one game at once (SETTINGS-666)', () => {
    it("SETTINGS-666: the unanswered copy's state is not read under the other's Allow, when the allowed one opened last", async () => {
        const unanswered = await wrapper();
        const allowed = await wrapper();
        unanswered(opened(UNANSWERED, 4124));
        allowed(opened(ALLOWED, 4123));
        await until(() => heard === 2);
        unanswered(streamed);
        await until(() => heard === 3);
        expect(daemon.activeGame()).toBeNull();
        allowed(streamed);
        await until(() => daemon.activeGame() === 'g');
    });

    it('SETTINGS-666: and when the unanswered copy opened last, its state is not read either', async () => {
        const allowed = await wrapper();
        const unanswered = await wrapper();
        allowed(opened(ALLOWED, 4123));
        unanswered(opened(UNANSWERED, 4124));
        await until(() => heard === 2);
        unanswered(streamed);
        await until(() => heard === 3);
        expect(daemon.activeGame()).toBeNull();
    });

    it('SETTINGS-666: a wrapper that never said what it opened is asked about as a program no one named', async () => {
        const silent = await wrapper();
        silent(streamed);
        await until(() => heard === 1);
        expect(daemon.activeGame()).toBeNull();
        expect(daemon.consent.stateFor({ canChange: true }).prompts).toHaveLength(1);
    });

    it("SETTINGS-666: with an allowed copy's session open, a wrapper that said nothing is not read either", async () => {
        const allowed = await wrapper();
        const silent = await wrapper();
        allowed(opened(ALLOWED, 4123));
        await until(() => heard === 1);
        silent(streamed);
        await until(() => heard === 2);
        expect(daemon.activeGame()).toBeNull();
        allowed(streamed);
        await until(() => daemon.activeGame() === 'g');
    });

    it('SETTINGS-666: when the copy opened last closes, the other copy is still read under its own Allow', async () => {
        const allowed = await wrapper();
        const unanswered = await wrapper();
        allowed(opened(ALLOWED, 4123));
        unanswered(opened(UNANSWERED, 4124));
        await until(() => heard === 2);
        wrappers[1]?.destroy();
        await until(() => {
            allowed(streamed);
            return daemon.activeGame() === 'g';
        });
        expect(daemon.consent.stateFor({ canChange: true }).prompts).toEqual([]);
    });
});
