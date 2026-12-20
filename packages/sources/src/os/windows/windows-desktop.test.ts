import { describe, expect, it } from 'vitest';
import { windowsDesktop } from './windows-desktop.js';

describe('Windows behind Os.desktop', () => {
    it('OSDESK-01: opens a page with explorer.exe by its full path under SystemRoot, never a bare name; no SystemRoot is an error', () => {
        expect(windowsDesktop.pageOpener({ SystemRoot: 'C:\\WINDOWS' })).toBe(
            'C:\\WINDOWS\\explorer.exe',
        );
        expect(() => windowsDesktop.pageOpener({})).toThrow('SystemRoot is not set');
        expect(() => windowsDesktop.pageOpener({ SystemRoot: '' })).toThrow(
            'SystemRoot is not set',
        );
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

    it('OSDESK-04, UNINSTALL-09: the install folder is the one above app\\GameSlate.exe, and nothing else is a bundle', () => {
        const folder = 'C:\\Users\\u\\AppData\\Local\\Programs\\GameSlate';
        expect(windowsDesktop.installFolderOf(`${folder}\\app\\gameslate.EXE`)).toBe(folder);
        expect(windowsDesktop.installFolderOf(`${folder}\\APP\\GameSlate.exe`)).toBe(folder);
        expect(windowsDesktop.installFolderOf(`${folder}\\apps\\GameSlate.exe`)).toBeNull();
        expect(windowsDesktop.installFolderOf(`${folder}\\GameSlate.exe`)).toBeNull();
        expect(windowsDesktop.installFolderOf(`${folder}\\app\\node.exe`)).toBeNull();
    });

    it('OSDESK-05: reports itself as Node names it: win32', () => {
        expect(windowsDesktop.platformName).toBe('win32');
    });
});
