import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { linuxDesktop } from './linux-desktop.js';

describe('Linux behind Os.desktop', () => {
    it('OSDESK-01: opens a page with xdg-open', () => {
        expect(linuxDesktop.pageOpener({})).toBe('xdg-open');
    });

    it('OSDESK-02: scans for games itself, by /proc', () => {
        expect(linuxDesktop.directAttach).toBe(true);
        expect(linuxDesktop.waitsForFileInUse).toBe(false);
    });

    it('OSDESK-03: has no tray', () => {
        expect(linuxDesktop.tray).toBe(false);
    });

    it('OSDESK-04: cannot uninstall from the page, paths shown with /', () => {
        expect(linuxDesktop.uninstallsFromPage).toBe(false);
        expect(linuxDesktop.pathSeparator).toBe('/');
    });

    it('OSDESK-04: is never asked for an install folder', () => {
        expect(() => linuxDesktop.installFolderOf('/usr/bin/node')).toThrow(/no installer/);
    });

    it('OSDESK-07: finds no install to uninstall, whatever the program, and reads no folder', () => {
        const readdir = vi.spyOn(fs, 'readdirSync');
        try {
            expect(linuxDesktop.findInstall('/usr/bin/node')).toEqual({
                install: { kind: 'unsupported' },
                uninstaller: null,
            });
            expect(linuxDesktop.findInstall('C:\\Users\\u\\Mabel\\app\\Mabel.exe')).toEqual({
                install: { kind: 'unsupported' },
                uninstaller: null,
            });
            expect(readdir).not.toHaveBeenCalled();
        } finally {
            readdir.mockRestore();
        }
    });

    it('OSDESK-05: reports itself as Node names it: linux', () => {
        expect(linuxDesktop.platformName).toBe('linux');
    });

    describe('OSDESK-08: whether the session has a screen to open a page on', () => {
        it.each([
            ['a desktop on X', { DISPLAY: ':0' }, true],
            ['a desktop on Wayland', { WAYLAND_DISPLAY: 'wayland-0' }, true],
            ['no display at all', {}, false],
            ['empty display variables', { DISPLAY: '', WAYLAND_DISPLAY: '' }, false],
            [
                'ssh -X: SSH_CONNECTION wins over DISPLAY',
                { SSH_CONNECTION: '1.2.3.4 5 6.7.8.9 22', DISPLAY: 'localhost:10.0' },
                false,
            ],
            [
                'ssh with a tty: SSH_TTY wins over WAYLAND_DISPLAY',
                { SSH_TTY: '/dev/pts/0', WAYLAND_DISPLAY: 'wayland-0' },
                false,
            ],
            [
                'gaming mode on ChimeraOS (gamescope), which has a DISPLAY',
                { XDG_CURRENT_DESKTOP: 'gamescope', DISPLAY: ':0' },
                false,
            ],
            [
                'gaming mode named in any case, by the session',
                { XDG_SESSION_DESKTOP: 'GameScope-Wayland', WAYLAND_DISPLAY: 'gs-0' },
                false,
            ],
            [
                'a hostile desktop name only mentioning nothing of gaming mode',
                { XDG_CURRENT_DESKTOP: 'KDE', DISPLAY: ':0' },
                true,
            ],
        ])('%s', (_name, env, screen) => {
            expect(linuxDesktop.hasScreen(env)).toBe(screen);
        });
    });

    describe('OSDESK-09: whether Mabel runs with more rights than the player', () => {
        it.each([
            ['an ordinary session', {}, false],
            ['under sudo', { SUDO_USER: 'deck' }, true],
            ['under sudo, by uid', { SUDO_UID: '1000' }, true],
            ['under pkexec', { PKEXEC_UID: '1000' }, true],
            ['an empty SUDO_USER is not sudo', { SUDO_USER: '' }, false],
        ])('%s', (_name, env, elevated) => {
            vi.spyOn(process, 'getuid').mockReturnValue(1000);
            try {
                expect(linuxDesktop.elevated(env)).toBe(elevated);
            } finally {
                vi.restoreAllMocks();
            }
        });

        it('root (uid 0) is elevated, with no variable to say so', () => {
            vi.spyOn(process, 'getuid').mockReturnValue(0);
            try {
                expect(linuxDesktop.elevated({})).toBe(true);
            } finally {
                vi.restoreAllMocks();
            }
        });
    });
});

describe('STEAMENTRY-29: what starts Mabel again on Linux', () => {
    const unit = { MABEL_STARTS_AGAIN: 'unit', SYSTEMD_EXEC_PID: '812' };
    it.each<[string, NodeJS.ProcessEnv, boolean]>([
        ['our unit, which systemd says this process is', unit, true],
        ['a unit installed before the line', { SYSTEMD_EXEC_PID: '812' }, false],
        ['started by hand where the line is set', { MABEL_STARTS_AGAIN: 'unit' }, false],
        ['a child that inherited both', { ...unit, SYSTEMD_EXEC_PID: '811' }, false],
        ['nothing', {}, false],
    ])('STEAMENTRY-29: %s', (_what, env, again) => {
        expect(linuxDesktop.startsAgain(env, 812)).toBe(again);
    });

    it('STEAMENTRY-29: systemd starts a killed one again too', () => {
        expect(linuxDesktop.startsAgainWhenKilled).toBe(true);
    });
});
