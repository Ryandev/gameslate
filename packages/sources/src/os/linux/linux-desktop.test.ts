import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { linuxDesktop } from './linux-desktop.js';

describe('Linux behind Os.desktop', () => {
    it('OSDESK-01: opens a page with xdg-open', () => {
        expect(linuxDesktop.pageOpener({})).toBe('xdg-open');
    });

    it('OSDESK-02: scans for games itself, by /proc', () => {
        expect(linuxDesktop.directAttach).toBe(true);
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
            expect(linuxDesktop.findInstall('C:\\Users\\u\\GameSlate\\app\\GameSlate.exe')).toEqual(
                {
                    install: { kind: 'unsupported' },
                    uninstaller: null,
                },
            );
            expect(readdir).not.toHaveBeenCalled();
        } finally {
            readdir.mockRestore();
        }
    });

    it('OSDESK-05: reports itself as Node names it: linux', () => {
        expect(linuxDesktop.platformName).toBe('linux');
    });
});
