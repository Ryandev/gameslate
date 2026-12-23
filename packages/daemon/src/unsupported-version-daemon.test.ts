import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { deadlineIn } from '@gameslate/sources';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { IpcMessageSchema } from './config/boundaries.js';
import { GameSlateDaemon } from './server.js';

/* #317: a found game in a version no plugin checked, as a launch wrapper tells the daemon and a
 * screen is told: the notice is the core's own, built from the core's pinned list. */

const SOH = 'ship-of-harkinian';
const BUILD = '0cd3fd52dd8834afa2fee593e555cb3ea893fab2';

let tmp = '';
let daemon: GameSlateDaemon;
let wrapper: net.Socket;
beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-unsupported-v-'));
    daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        localAssetsDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    await daemon.start();
    wrapper = net.createConnection(path.join(tmp, 's.sock'));
    await new Promise(r => wrapper.once('connect', r));
});
afterEach(async () => {
    wrapper.destroy();
    await daemon.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
});

const send = (msg: object) => wrapper.write(`${JSON.stringify(msg)}\n`);

async function until(done: () => boolean): Promise<void> {
    const passed = deadlineIn(10_000);
    while (!done()) {
        if (passed()) throw new Error('condition never held');
        await new Promise(r => setTimeout(r, 5));
    }
}

async function screen() {
    const frames: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.port}/ws`);
    ws.on('message', (d: Buffer) => {
        frames.push(JSON.parse(d.toString('utf8')) as Record<string, unknown>);
    });
    await new Promise(r => ws.once('open', r));
    const of = (type: string) => frames.filter(f => f.type === type);
    return { frames, of, close: () => ws.close() };
}

describe('the plain-words notice, from the wrapper to the screen', () => {
    it("SHELL-37: a wrapper that found an unchecked version is told to every screen, with the core's own words", async () => {
        const live = await screen();
        send({
            type: 'bridge:unsupported',
            detail: `soh.elf (buildId ${BUILD} not in verified offset table)`,
            version: { gameId: SOH, buildId: BUILD },
        });
        await until(() => live.of('game:unsupported').length === 1);
        expect(live.of('game:unsupported')[0]).toMatchObject({
            detail: `soh.elf (buildId ${BUILD} not in verified offset table)`,
            version: {
                game: 'The Legend of Zelda: Ocarina of Time (Ship of Harkinian)',
                buildId: BUILD,
                supportUrl: 'https://github.com/Ryandev/gameslate-shipofharkinian/issues',
            },
        });
        live.close();
    });

    it("SHELL-33: a screen that connects later is told it in its hello, and none once it's cleared", async () => {
        const first = await screen();
        send({
            type: 'bridge:unsupported',
            detail: 'x',
            version: { gameId: SOH, buildId: BUILD },
        });
        await until(() => first.of('game:unsupported').length === 1);
        const late = await screen();
        await until(() => late.of('hello').length === 1);
        expect(late.of('hello')[0]).toMatchObject({
            unsupportedVersion: { buildId: BUILD },
        });
        daemon.reportUnsupported(null);
        await until(() => late.of('game:unsupported').length === 1);
        expect(late.of('game:unsupported')[0]).toEqual({ type: 'game:unsupported', detail: null });
        const after = await screen();
        await until(() => after.of('hello').length === 1);
        expect(after.of('hello')[0]?.unsupportedVersion ?? null).toBeNull();
        first.close();
        late.close();
        after.close();
    });

    it("SHELL-33: a wrapper takes back its own line when the game is gone, and not another line's", async () => {
        const live = await screen();
        send({
            type: 'bridge:unsupported',
            detail: 'mine',
            version: { gameId: SOH, buildId: BUILD },
        });
        await until(() => live.of('game:unsupported').length === 1);
        send({ type: 'bridge:unsupported-gone', detail: 'another line' });
        send({ type: 'bridge:unsupported-gone', detail: 'mine' });
        await until(() => live.of('game:unsupported').length === 2);
        expect(live.of('game:unsupported')[1]).toEqual({ type: 'game:unsupported', detail: null });
        live.close();
    });

    it("SHELL-39: a game the core doesn't list, and a build id that is no plain token, reach the screen as neither a name nor an id", async () => {
        const live = await screen();
        send({
            type: 'bridge:unsupported',
            detail: 'x',
            version: { gameId: 'steam-account-name', buildId: 'https://evil.example/?t=secret' },
        });
        await until(() => live.of('game:unsupported').length === 1);
        expect(live.of('game:unsupported')[0]?.version).toEqual({
            game: null,
            works: [],
            supportUrl: null,
            buildId: null,
        });
        live.close();
    });

    it('SHELL-39: the wrapper link takes a version only as a game id and a build id', () => {
        const base = { type: 'bridge:unsupported', detail: 'x' };
        expect(
            IpcMessageSchema.safeParse({ ...base, version: { gameId: SOH, buildId: null } })
                .success,
        ).toBe(true);
        expect(IpcMessageSchema.safeParse({ ...base }).success).toBe(true);
        expect(
            IpcMessageSchema.safeParse({
                ...base,
                version: { gameId: SOH, buildId: 'a', url: 'https://evil.example' },
            }).success,
        ).toBe(false);
        expect(
            IpcMessageSchema.safeParse({
                ...base,
                version: { gameId: SOH, buildId: 'a'.repeat(300) },
            }).success,
        ).toBe(false);
    });
});
