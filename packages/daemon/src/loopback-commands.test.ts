import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@mabelguide/sources';
import type { OsDesktop } from '@mabelguide/sources';
import { MabelDaemon } from './server.js';
import { runLoopbackCommand, type Host } from './loopback-commands.js';

/* the daemon asks the current OS what the PC is: Linux where the tests run on a Mac, which
 * Mabel doesn't support */
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor(process.platform === 'win32' ? 'win32' : 'linux'),
    };
});

/* Which commands ask the Mabel running on this computer, and which start one (cli.ts goes
 * on to start a daemon on null). */

describe('the commands that ask the running Mabel', () => {
    it('PAIRING-35: `mabel certificate …` is one: it never starts a second Mabel', async () => {
        const lines: string[] = [];
        const terminal = {
            appDir: undefined,
            configDir: '/nowhere',
            say: (line: string) => lines.push(line),
            command: '~/.local/bin/mabel',
        };
        expect(await runLoopbackCommand('certificate', ['bogus'], 4310, terminal)).toBe(2);
        expect(lines[0]).toMatch(/^Usage: ~\/\.local\/bin\/mabel certificate reset \[--yes\]/);
    });

    it.each([['daemon'], ['run'], ['extract-assets'], ['drive']] as const)(
        '%s is not: it runs here',
        async sub => {
            const terminal = {
                appDir: undefined,
                configDir: '/nowhere',
                say: () => undefined,
                command: '~/.local/bin/mabel',
            };
            expect(await runLoopbackCommand(sub, [], 4310, terminal)).toBeNull();
        },
    );
});

/* A Factory reset typed on the PC opens its page as the install does (PAIRING-65), against a
 * started daemon: the OS's opener and screen are the test's own, so nothing really opens. */
describe('mabel pairing reset opens the PC’s page (PAIRING-65)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reset-opens-'));
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    beforeAll(() => daemon.start());
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const desktop: OsDesktop = {
        platformName: 'linux',
        pageOpener: () => 'xdg-open',
        directAttach: true,
        waitsForFileInUse: false,
        tray: false,
        uninstallsFromPage: false,
        installFolderOf: () => null,
        findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
        recordInstalledVersion: () => Promise.resolve('unsupported'),
        pathSeparator: '/',
        hasScreen: env => env.DISPLAY !== undefined && env.SSH_CONNECTION === undefined,
        elevated: () => false,
    };
    /* Share's answer comes from the OS's network reader, which only Linux and Windows have: the
     * test says the network is off, and everything else is the daemon's own */
    beforeAll(() => {
        const real = globalThis.fetch;
        vi.stubGlobal('fetch', (url: URL | string, init?: RequestInit) => {
            const route = new URL(url).pathname;
            if (route === '/api/network') return Promise.resolve(Response.json({ lan: false }));
            const said = answers.get(route);
            return said === undefined ? real(url, init) : Promise.resolve(Response.json(said));
        });
    });
    afterAll(() => {
        vi.unstubAllGlobals();
    });
    /* what a test makes the daemon answer after the reset: a claim or a game that came in
     * between */
    const answers = new Map<string, unknown>();
    afterEach(() => answers.clear());

    function reset(env: NodeJS.ProcessEnv, elevated = false) {
        const lines: string[] = [];
        const open = vi.fn((_program: string, _url: string) => Promise.resolve(true));
        const host: Host = {
            env,
            desktop: { ...desktop, elevated: () => elevated },
            open,
            uid: undefined,
        };
        const terminal = {
            appDir: undefined,
            configDir: dir,
            say: (l: string) => void lines.push(l),
            command: '~/.local/bin/mabel',
            host,
        };
        return {
            lines,
            open,
            run: () => runLoopbackCommand('pairing', ['reset', '--yes'], daemon.port, terminal),
        };
    }

    it('PAIRING-65: with a screen it hands the opener the page once, after the reset', async () => {
        const c = reset({ DISPLAY: ':0' });
        expect(await c.run()).toBe(0);
        expect(c.open).toHaveBeenCalledTimes(1);
        expect(c.open).toHaveBeenCalledWith('xdg-open', `http://localhost:${daemon.port}/`);
        expect(c.lines).toEqual([
            'Mabel was reset. Every device is removed, including the primary one. The next device to open Mabel becomes the primary device.',
            'Opening Mabel in your browser to set up this PC.',
        ]);
    });

    it('PAIRING-65, 52: over SSH it opens nothing and prints PAIRING-52’s words', async () => {
        const c = reset({ DISPLAY: ':0', SSH_CONNECTION: '10.0.0.2 5555 10.0.0.9 22' });
        expect(await c.run()).toBe(0);
        expect(c.open).not.toHaveBeenCalled();
        expect(c.lines[1]).toContain(
            `No screen to open Mabel on from here, so nothing was opened. The first device to open Mabel becomes its primary device. On this PC, open http://localhost:${daemon.port}/ in its browser`,
        );
    });

    it('PAIRING-65, 58: elevated it opens nothing and prints the link', async () => {
        const c = reset({ DISPLAY: ':0' }, true);
        expect(await c.run()).toBe(0);
        expect(c.open).not.toHaveBeenCalled();
        expect(c.lines[1]).toContain(
            "This reset runs with administrator rights, or isn't the account Mabel's settings belong to, so nothing was opened.",
        );
    });

    it('PAIRING-65, 54: a game running opens nothing and prints the link', async () => {
        answers.set('/healthz', { ok: true, activeGameId: 'oot', seq: 1 });
        const c = reset({ DISPLAY: ':0' });
        expect(await c.run()).toBe(0);
        expect(c.open).not.toHaveBeenCalled();
        expect(c.lines[1]).toContain('A game is running, so nothing was opened.');
    });

    it('PAIRING-65: a device that claimed right after the reset is not told "already set up": the page opens and says who won', async () => {
        answers.set('/api/pairing', { asker: 'pc', devices: [], pending: [], main: 'device' });
        const c = reset({ DISPLAY: ':0' });
        expect(await c.run()).toBe(0);
        expect(c.lines.join('\n')).not.toContain('already set up');
        expect(c.open).toHaveBeenCalledExactlyOnceWith(
            'xdg-open',
            `http://localhost:${daemon.port}/`,
        );
    });
});

/* `mabel connect` is the tray's choice for a PC with no tray (FIRSTRUN-05): the same ask of the
 * running Mabel, then the PC's page. The OS's opener is the test's own. */
describe('mabel connect (FIRSTRUN-05)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-connect-cmd-'));
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: dir,
        configDir: dir,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    beforeAll(() => daemon.start());
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const desktop: OsDesktop = {
        platformName: 'linux',
        pageOpener: () => 'xdg-open',
        directAttach: true,
        waitsForFileInUse: false,
        tray: false,
        uninstallsFromPage: false,
        installFolderOf: () => null,
        findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
        recordInstalledVersion: () => Promise.resolve('unsupported'),
        pathSeparator: '/',
        hasScreen: env => env.DISPLAY !== undefined,
        elevated: () => false,
    };
    const run = async (env: NodeJS.ProcessEnv, opens = true) => {
        const lines: string[] = [];
        const open = vi.fn((_program: string, _url: string) => Promise.resolve(opens));
        const exit = await runLoopbackCommand('connect', [], daemon.port, {
            appDir: undefined,
            configDir: dir,
            say: line => lines.push(line),
            command: '~/.local/bin/mabel',
            host: { env, desktop, open, uid: process.getuid?.() },
        });
        return { exit, lines, open };
    };
    const claim = () =>
        fetch(`http://localhost:${daemon.port}/api/pairing/claim`, { method: 'POST', body: '{}' });

    it('FIRSTRUN-04, 05: with no primary device it turns nothing on, says so, and opens the PC’s page', async () => {
        const { exit, lines, open } = await run({ DISPLAY: ':0' });
        expect(exit).toBe(0);
        expect(daemon.lanAccess).toBe(false);
        expect(lines.join('\n')).toContain('nothing was turned on');
        expect(open).toHaveBeenCalledExactlyOnceWith(
            'xdg-open',
            `http://localhost:${daemon.port}/`,
        );
    });

    it('FIRSTRUN-05: with a primary device it turns the network on, and the page it opens has no query or fragment', async () => {
        expect((await claim()).status).toBe(200);
        const { exit, open } = await run({ DISPLAY: ':0' });
        expect(exit).toBe(0);
        expect(daemon.lanAccess).toBe(true);
        expect(open.mock.calls[0]?.[1]).toBe(`http://localhost:${daemon.port}/`);
    });

    it('FIRSTRUN-05: with no screen, or an opener that will not start, it prints the link and opens nothing', async () => {
        const over = await run({});
        expect(over.open).not.toHaveBeenCalled();
        expect(over.lines.at(-1)).toBe(
            `Connect a phone or tablet: open http://localhost:${daemon.port}/ on this computer.`,
        );
        const stuck = await run({ DISPLAY: ':0' }, false);
        expect(stuck.lines.at(-1)).toContain('open http://localhost:');
        expect(stuck.exit).toBe(0);
    });

    it('FIRSTRUN-05: nothing answering is said, and exits 1', async () => {
        const lines: string[] = [];
        const exit = await runLoopbackCommand('connect', [], 1, {
            appDir: undefined,
            configDir: dir,
            say: line => lines.push(line),
            command: '~/.local/bin/mabel',
            host: { env: { DISPLAY: ':0' }, desktop, open: () => Promise.resolve(true), uid: 1000 },
        });
        expect(exit).toBe(1);
        expect(lines[0]).toMatch(/isn't running on this computer/);
    });
});
