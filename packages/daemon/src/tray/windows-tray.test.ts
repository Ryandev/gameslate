import type { ConnectOutcome } from '../pairing/connect-phone.js';
import type { RestartRefusal } from '../cli/stop.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@mabelguide/sources';
import { osFor } from '@mabelguide/sources';
import { openPage, startWindowsTray, trayCommands } from './windows-tray.js';

/* the OS the tray asks: Linux, which has no tray, wherever the tests run, unless a test pins
 * Windows */
const pinned = vi.hoisted<{ platform: 'linux' | 'win32' }>(() => ({ platform: 'linux' }));
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor(pinned.platform) };
});
/* the tray's own thread is not started: what the gate hands it is what the tests read */
const started = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock('./tray.js', () => ({
    startTray: (options: unknown) => {
        started.calls.push(options);
        return { stop: () => Promise.resolve() };
    },
}));
afterEach(() => {
    pinned.platform = 'linux';
    started.calls.length = 0;
});

/* the OS's screen, elevation and opener are the test's own: nothing really opens */
function theirComputer(
    over: { screen?: boolean; elevated?: boolean; game?: string | null; share?: string | null },
    opens: boolean | 'throws' = true,
) {
    const open = vi.fn((_program: string, _url: string) =>
        opens === 'throws' ? Promise.reject(new Error('C:\\secret path')) : Promise.resolve(opens),
    );
    const desktop: Sources.OsDesktop = {
        ...actualDesktop(),
        pageOpener: () => 'C:\\WINDOWS\\explorer.exe',
        hasScreen: () => over.screen ?? true,
        elevated: () => over.elevated ?? false,
    };
    return { open, opening: { env: {}, desktop, open, uid: undefined } };
}
function actualDesktop(): Sources.OsDesktop {
    return osFor('win32').desktop;
}

describe('startWindowsTray', () => {
    const hooks = {
        daemon: {
            activeGame: () => null,
            connect: { fromPc: vi.fn() },
            pairing: { resetByPc: vi.fn(), shareLink: () => null },
        },
        titleOf: (id: string) => id,
        stop: { restart: () => Promise.resolve(null), quit: () => {} },
        log: () => undefined,
    };

    it("OSDESK-03: starts no tray without the launcher's folder (a plain `mabel daemon`), even on Windows", () => {
        pinned.platform = 'win32';
        expect(startWindowsTray(undefined, 4310, hooks)).toBeNull();
        expect(started.calls).toEqual([]);
    });

    it('OSDESK-03: starts the tray on Windows given the launcher folder, on the daemon port', () => {
        pinned.platform = 'win32';
        expect(startWindowsTray('/app', 4310, hooks)).not.toBeNull();
        expect(started.calls).toEqual([expect.objectContaining({ port: 4310 })]);
    });

    it('OSDESK-03: starts no tray where the OS has none, even given the launcher folder', () => {
        expect(startWindowsTray('/app', 4310, hooks)).toBeNull();
        expect(started.calls).toEqual([]);
    });
});

describe('openPage', () => {
    it("TRAY-14: a browser opener that won't start is said and handed back, so the second double-click's window stops", async () => {
        const lines: string[] = [];
        const started = vi.fn();
        openPage(
            { program: '/nonexistent/mabel-opener', url: 'http://192.168.1.20:4310/' },
            l => lines.push(l),
            started,
        );
        await vi.waitFor(() => expect(started).toHaveBeenCalledExactlyOnceWith(false));
        expect(lines).toEqual([
            "  Opening http://192.168.1.20:4310/ in this computer's browser",
            expect.stringMatching(/^\[open\] .*ENOENT/),
        ]);
    });

    it('TRAY-14: a browser opener that starts is handed back as started', async () => {
        const started = vi.fn();
        openPage({ program: process.execPath, url: '--version' }, () => {}, started);
        await vi.waitFor(() => expect(started).toHaveBeenCalledExactlyOnceWith(true));
    });
});

describe('trayCommands', () => {
    function wired(
        over: {
            screen?: boolean;
            elevated?: boolean;
            game?: string | null;
            share?: string | null;
            refused?: RestartRefusal;
        } = {},
        opens: boolean | 'throws' = true,
    ) {
        const resetByPc = vi.fn();
        const fromPc = vi.fn((): Promise<ConnectOutcome> =>
            Promise.resolve({ network: 'on', problem: null }),
        );
        const stop = {
            restart: vi.fn(() => Promise.resolve(over.refused ?? null)),
            quit: vi.fn(),
        };
        const lines: string[] = [];
        const { open, opening } = theirComputer(over, opens);
        const commands = trayCommands(4310, {
            daemon: {
                activeGame: () => over.game ?? null,
                connect: { fromPc },
                pairing: { resetByPc, shareLink: () => over.share ?? null },
            },
            titleOf: id => id,
            stop,
            log: l => lines.push(l),
            opening,
        });
        return { commands, reset: resetByPc, stop, lines, open, fromPc };
    }
    const settled = () => new Promise(resolve => setImmediate(resolve));

    it("FIRSTRUN-03, 04: Connect a phone or tablet asks the daemon's own act, then opens the PC's page, and nothing else", async () => {
        const w = wired();
        expect(w.commands.run('connect')).toBe('done');
        await settled();
        expect(w.fromPc).toHaveBeenCalledOnce();
        expect(w.open).toHaveBeenCalledExactlyOnceWith(
            'C:\\WINDOWS\\explorer.exe',
            'http://localhost:4310/',
        );
        expect(w.reset).not.toHaveBeenCalled();
        expect(w.stop.restart).not.toHaveBeenCalled();
        expect(w.stop.quit).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-04: a refused switch is said in the log, and the page still opens', async () => {
        const w = wired();
        w.fromPc.mockResolvedValueOnce({ network: 'left-off', problem: 'it would not listen' });
        w.commands.run('connect');
        await settled();
        expect(w.lines).toContain('[tray] it would not listen');
        expect(w.open).toHaveBeenCalledOnce();
    });

    it("TRAY-13: Factory reset resets the daemon's own pairing, and nothing else", async () => {
        const w = wired();
        expect(w.commands.run('factory-reset')).toBe('done');
        expect(w.reset).toHaveBeenCalledOnce();
        expect(w.stop.restart).not.toHaveBeenCalled();
        expect(w.stop.quit).not.toHaveBeenCalled();
        await settled();
        expect(w.lines).toEqual([
            '[tray] Factory reset: every device, the primary one too, and every pending code is removed',
            '[tray] Opening Mabel in your browser to set up this PC.',
        ]);
    });

    it('TRAY-13, PAIRING-65: after a reset that worked, with a screen and no game, it opens localhost once', async () => {
        const w = wired();
        w.commands.run('factory-reset');
        await settled();
        expect(w.open).toHaveBeenCalledExactlyOnceWith(
            'C:\\WINDOWS\\explorer.exe',
            'http://localhost:4310/',
        );
        expect(w.lines).toContain('[tray] Opening Mabel in your browser to set up this PC.');
    });

    it.each([
        ['no display', { screen: false }, 'No screen to open Mabel on from here,'],
        ['a game running', { game: 'oot' }, 'A game is running,'],
        [
            'an elevated session',
            { elevated: true },
            "This reset runs with administrator rights, or isn't the account Mabel's settings belong to,",
        ],
    ])(
        'TRAY-13, PAIRING-65, 52, 54, 58: with %s it opens nothing and logs the link',
        async (_why, over, because) => {
            const w = wired({ ...over, share: 'http://gamingpc.local:4310/' });
            w.commands.run('factory-reset');
            await settled();
            expect(w.open).not.toHaveBeenCalled();
            expect(w.lines).toContain(
                `[tray] ${because} so nothing was opened. The first device to open Mabel becomes its primary device. On this PC, open http://localhost:4310/ in its browser; on another device, open http://gamingpc.local:4310/.`,
            );
        },
    );

    it.each([
        ['says it did not start', false],
        ['throws', 'throws' as const],
    ])(
        'TRAY-13, PAIRING-53: an opener that %s is said in Mabel’s words, and the reset stands',
        async (_how, opens) => {
            const w = wired({}, opens);
            expect(w.commands.run('factory-reset')).toBe('done');
            await settled();
            const said = w.lines.join('\n');
            expect(said).toContain(
                "Mabel couldn't start the program that opens a page, so nothing was opened.",
            );
            expect(said).not.toContain('secret path');
        },
    );

    it("TRAY-13, PAIRING-65: a reset the daemon's pairing can't write opens nothing", async () => {
        const w = wired();
        w.reset.mockImplementation(() => {
            throw new Error('EPERM: rename pairing.json');
        });
        expect(w.commands.run('factory-reset')).toBe('reset-failed');
        expect(w.stop.restart).not.toHaveBeenCalled();
        expect(w.stop.quit).not.toHaveBeenCalled();
        await settled();
        expect(w.open).not.toHaveBeenCalled();
        expect(w.lines).toEqual(['[tray] Factory reset failed: EPERM: rename pairing.json']);
    });

    it('TRAY-05, TRAY-06: Restart and Quit are the daemon’s own stop, each its own way', () => {
        const restart = wired();
        restart.commands.run('restart');
        expect(restart.stop.restart).toHaveBeenCalledOnce();
        expect(restart.stop.quit).not.toHaveBeenCalled();
        const quit = wired();
        quit.commands.run('quit');
        expect(quit.stop.quit).toHaveBeenCalledOnce();
        expect(quit.stop.restart).not.toHaveBeenCalled();
        expect(quit.reset).not.toHaveBeenCalled();
        expect(quit.open).not.toHaveBeenCalled();
    });

    it('STEAMENTRY-30: a Restart that is refused is told, and the tray goes on', async () => {
        const w = wired({ refused: 'update-trial' });
        const told = vi.fn();
        expect(w.commands.run('restart', told)).toBe('done');
        await settled();
        expect(told).toHaveBeenCalledExactlyOnceWith('update-trial');
        expect(w.commands.run('open')).toBe('done');
    });
});
