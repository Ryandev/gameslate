import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameState } from '@mabelguide/sdk';
import type { GamePlugin } from '@mabelguide/sources';
import { describe, expect, it, vi } from 'vitest';
import { FakeOpener } from '../testing/fake-opener.js';
import { IpcMessageSchema } from '../config/boundaries.js';
import { LaunchWrapperIpc } from '../ipc-server.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { readProcStat } from './launch-descent.js';
import { descendantPids } from './process-walk.js';
import {
    bridgeStateMessage,
    ReadingAnnouncer,
    unsupportedMessage,
    runLaunchWrapper,
    WrapperProblems,
} from './launch-wrapper.js';
import { startFailure, unstartedFailure } from './start-game.js';
import type * as Sources from '@mabelguide/sources';

/* these tests drive the Linux code paths (a fake or the real /proc): the barrel's currentOs is
 * pinned to Linux, so the daemon's own calls do; code inside sources that reads os/current
 * directly is passed its OS where a test needs one */
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor('linux') };
});

describe('descendantPids', () => {
    it('walks the whole tree breadth first (Proton: steam → reaper → wine → game)', () => {
        const children = new Map([
            [1, [2, 3]],
            [2, [4]],
            [4, [5]],
            [9, [10]],
        ]);
        expect(descendantPids(1, children)).toEqual([2, 3, 4, 5]);
        expect(descendantPids(5, children)).toEqual([]);
    });
});

/* "Closing the sandbox" item 4: the daemon reads only a connected wrapper's descendants, so the
 * wrapper introduces itself on every connection, including after the daemon restarts. */
describe('bridgeStateMessage', () => {
    const source: GamePlugin = {
        gameId: 'g',
        stateSchemaVersion: 2,
        capabilities: ['location'],
        supportedBuildIds: new Map(),
        executableHints: [],
        createSession: () => null,
    };
    const state: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'a',
        position: null,
        inventory: [],
        objectives: {},
        flags: {},
    };

    /* the daemon keeps a session only under the build that read it */
    it('names the plugin build that read the state, in a message the daemon accepts', () => {
        const msg = bridgeStateMessage(source, { id: 'p', version: '1.0.0' }, state);
        expect(IpcMessageSchema.parse(msg)).toMatchObject({
            type: 'bridge:state',
            gameId: 'g',
            plugin: { id: 'p', version: '1.0.0' },
        });
    });

    it('omits the build when the game has none listed', () => {
        expect(bridgeStateMessage(source, undefined, state)).not.toHaveProperty('plugin');
    });
});

describe('runLaunchWrapper on an OS with no endpoint (OSDIR-05)', () => {
    it('says why and exits 2 without starting the command', async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const code = await runLaunchWrapper(
            ['touch', '/nonexistent/should-not-run'],
            { kind: 'none', why: 'launch wrappers are Linux only' },
            {} as never,
        );
        expect(code).toBe(2);
        expect(said).toHaveBeenCalledWith('mabel run: launch wrappers are Linux only');
        said.mockRestore();
    });
});

describe('runLaunchWrapper', () => {
    const until = async (what: string, check: () => boolean) => {
        for (let i = 0; i < 250 && !check(); i++) await new Promise(r => setTimeout(r, 20));
        if (!check()) throw new Error(`timed out waiting for ${what}`);
    };
    /* the wrapped `sleep`: this process's child running it */
    const sleepChild = () =>
        fs
            .readdirSync(`/proc/${process.pid}/task`)
            .flatMap(t =>
                fs.readFileSync(`/proc/${process.pid}/task/${t}/children`, 'utf8').split(' '),
            )
            .filter(pid => pid.trim() !== '')
            .map(Number)
            .find(pid => fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').startsWith('sleep\0'));

    it('introduces itself to the daemon, and again after the daemon restarts', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsrun-'));
        const sock = path.join(dir, 's');
        const handlers = { onMessage: () => {}, onGameGone: () => {} };
        const me = { pid: process.pid, startTime: readProcStat(process.pid)?.startTime };
        let ipc = new LaunchWrapperIpc(sock, handlers);
        await ipc.start();
        const problems = new WrapperProblems();
        const relinked = vi.spyOn(problems, 'relinked');
        const tellAgain = vi.spyOn(problems, 'tellAgain');
        const looked = vi.spyOn(problems, 'lookAtNextTry');
        const resend = vi.spyOn(ReadingAnnouncer.prototype, 'resend');
        const run = runLaunchWrapper(
            ['sleep', '60'],
            { kind: 'unix-socket', path: sock },
            {
                plugins: [],
                providers: new Map(),
                hashes: new ImageHashes({ file: null, log: () => {} }),
                problems,
                opener: new FakeOpener(),
                gate: { refused: () => false, titleOf: id => id },
            },
        );
        try {
            await until('the hello', () => ipc.wrappers().length > 0);
            expect(ipc.wrappers()).toEqual([me]);
            await ipc.stop();
            ipc = new LaunchWrapperIpc(sock, handlers);
            await ipc.start();
            /* no game found, so nothing to send: it reconnects by itself */
            await until('the hello after a restart', () => ipc.wrappers().length > 0);
            expect(ipc.wrappers()).toEqual([me]);
            /* REPORTS-25: each connection lets a failed read be told again */
            expect(relinked).toHaveBeenCalledTimes(2);
            /* after the game it reads, which is how the daemon knows that the game may be read */
            const [, reading] = resend.mock.invocationCallOrder;
            const [, stopped] = relinked.mock.invocationCallOrder;
            expect(reading).toBeLessThan(stopped ?? 0);
            /* REPORTS-61: each tick looks whether a stopped game's next try moved */
            expect(looked).toHaveBeenCalled();
        } finally {
            /* no sleep when the wrapper never started it: the failure above is then the one to see */
            const sleep = sleepChild();
            try {
                if (sleep !== undefined) {
                    process.kill(sleep, 'SIGTERM');
                    await run;
                }
            } finally {
                await ipc.stop();
                fs.rmSync(dir, { recursive: true, force: true });
            }
        }
        /* and so does the game's end (its session stops) */
        expect(tellAgain).toHaveBeenCalledTimes(1);
        resend.mockRestore();
    });
});

describe('unsupportedMessage', () => {
    it('SHELL-37: carries the game and build id beside the line, in a message the daemon accepts', () => {
        const msg = unsupportedMessage('soh.elf (buildId abc not in verified offset table)', {
            gameId: 'g',
            buildId: 'abc',
        });
        expect(IpcMessageSchema.parse(msg)).toEqual({
            type: 'bridge:unsupported',
            detail: 'soh.elf (buildId abc not in verified offset table)',
            version: { gameId: 'g', buildId: 'abc' },
        });
    });

    it('SHELL-39: a build id that is no plain token is sent as none, so the message stays one the daemon accepts', () => {
        for (const buildId of ['a'.repeat(300), 'a'.repeat(129), 'has space', '<b>x</b>']) {
            const msg = unsupportedMessage('line', { gameId: 'g', buildId });
            expect(IpcMessageSchema.parse(msg)).toEqual({
                type: 'bridge:unsupported',
                detail: 'line',
                version: { gameId: 'g', buildId: null },
            });
        }
    });

    it('SHELL-37: a game with no version to say sends the line alone, as before', () => {
        expect(unsupportedMessage('x')).toEqual({ type: 'bridge:unsupported', detail: 'x' });
    });
});

describe('a game that cannot be started (FIRSTRUN-24)', () => {
    it('FIRSTRUN-24: says not found in words, with the ./ hint for a bare name only', () => {
        const e = { code: 'ENOENT', message: 'spawn soh.appimage ENOENT' };
        expect(startFailure('soh.appimage', e)).toEqual({
            text: "Couldn't find soh.appimage. If it's in this folder, type ./soh.appimage",
            exit: 127,
        });
        expect(startFailure('./games/soh.appimage', e).text).toBe(
            "Couldn't find ./games/soh.appimage.",
        );
    });

    it('FIRSTRUN-24: says when it is not allowed to run, and anything else plainly', () => {
        const denied = startFailure('./soh.appimage', { code: 'EACCES', message: 'x' });
        expect(denied.exit).toBe(126);
        expect(denied.text).toBe(
            "./soh.appimage isn't allowed to run. If it's a file you downloaded, make it runnable first: chmod +x ./soh.appimage",
        );
        expect(startFailure('x', { code: 'EMFILE', message: 'too many' })).toEqual({
            text: "Couldn't start x: too many",
            exit: 126,
        });
    });

    it('FIRSTRUN-24: an error after the game started (it has a pid) does not end the run', () => {
        const e = { code: 'EPERM', message: 'kill EPERM' };
        expect(unstartedFailure(4242, 'game', e)).toBeNull();
        expect(unstartedFailure(undefined, 'game', e)?.exit).toBe(126);
    });

    it('FIRSTRUN-24: a command that does not exist ends the run with 127 and a sentence, not a crash', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsrun-'));
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            /* a process starts one game, and another test here has started its own */
            vi.resetModules();
            const fresh = await import('./launch-wrapper.js');
            const code = await fresh.runLaunchWrapper(
                ['mabel-no-such-command'],
                { kind: 'unix-socket', path: path.join(dir, 's') },
                {
                    plugins: [],
                    providers: new Map(),
                    hashes: new ImageHashes({ file: null, log: () => {} }),
                    problems: new WrapperProblems(),
                    opener: new FakeOpener(),
                    gate: { refused: () => false, titleOf: id => id },
                },
            );
            expect(code).toBe(127);
            expect(said).toHaveBeenCalledWith(
                "mabel run: Couldn't find mabel-no-such-command. If it's in this folder, type ./mabel-no-such-command",
            );
        } finally {
            said.mockRestore();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
