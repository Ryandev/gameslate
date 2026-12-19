import { describe, expect, it } from 'vitest';
import { windowsDesktop } from './windows-desktop.js';

describe('Windows behind Os.desktop', () => {
    it('OSDESK-01: opens a page with explorer.exe', () => {
        expect(windowsDesktop.pageOpener).toBe('explorer.exe');
    });

    it('OSDESK-02: does not scan /proc for games', () => {
        expect(windowsDesktop.directAttach).toBe(false);
    });

    it('OSDESK-03: has the tray', () => {
        expect(windowsDesktop.tray).toBe(true);
    });

    it('OSDESK-04: runs the uninstaller from the page, paths shown with a backslash', () => {
        expect(windowsDesktop.uninstallsFromPage).toBe(true);
        expect(windowsDesktop.pathSeparator).toBe('\\');
    });

    it('OSDESK-05: reports itself as Node names it: win32', () => {
        expect(windowsDesktop.platformName).toBe('win32');
    });
});
