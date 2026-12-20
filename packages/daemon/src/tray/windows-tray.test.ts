import { describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import { openPage, startWindowsTray, trayCommands } from './windows-tray.js';
import { RESTART_TO_UPDATE } from '../updates/tester-updater.js';

/* the OS the tray asks: Linux, which has no tray, wherever the tests run */
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor('linux') };
});

describe('startWindowsTray', () => {
    it('OSDESK-03: starts no tray where the OS has none, even given the launcher folder', () => {
        const hooks = {
            daemon: { activeGame: () => null, pairing: { reset: vi.fn() } },
            titleOf: (id: string) => id,
            shutdown: () => Promise.resolve(),
            log: () => undefined,
        };
        expect(startWindowsTray('/app', 4310, hooks)).toBeNull();
    });
});

describe('openPage', () => {
    it("TRAY-14: a browser opener that won't start is said and handed back, so the second double-click's window stops", async () => {
        const lines: string[] = [];
        const started = vi.fn();
        openPage(
            { program: '/nonexistent/gameslate-opener', url: 'http://192.168.1.20:4310/' },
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
    function wired() {
        const reset = vi.fn();
        const shutdown = vi.fn(() => Promise.resolve());
        const lines: string[] = [];
        const commands = trayCommands(4310, {
            daemon: { activeGame: () => null, pairing: { reset } },
            titleOf: id => id,
            shutdown,
            log: l => lines.push(l),
        });
        return { commands, reset, shutdown, lines };
    }

    it("TRAY-13: Reset pairing resets the daemon's own pairing, and nothing else", () => {
        const w = wired();
        expect(w.commands.run('reset-pairing')).toBe('done');
        expect(w.reset).toHaveBeenCalledOnce();
        expect(w.shutdown).not.toHaveBeenCalled();
        expect(w.lines).toEqual([
            '[tray] Reset pairing: every paired device and pending code is removed',
        ]);
    });

    it("TRAY-13: a reset the daemon's pairing can't write comes back as failed, for the tray to say", () => {
        const w = wired();
        w.reset.mockImplementation(() => {
            throw new Error('EPERM: rename pairing.json');
        });
        expect(w.commands.run('reset-pairing')).toBe('reset-failed');
        expect(w.shutdown).not.toHaveBeenCalled();
        expect(w.lines).toEqual(['[tray] Reset pairing failed: EPERM: rename pairing.json']);
    });

    it('TRAY-05, TRAY-06: Restart and Quit are the daemon’s shutdown, with the restart code for Restart', () => {
        const restart = wired();
        restart.commands.run('restart');
        expect(restart.shutdown).toHaveBeenCalledExactlyOnceWith(RESTART_TO_UPDATE);
        const quit = wired();
        quit.commands.run('quit');
        expect(quit.shutdown).toHaveBeenCalledExactlyOnceWith(0);
        expect(quit.reset).not.toHaveBeenCalled();
    });
});
