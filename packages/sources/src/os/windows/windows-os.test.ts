import { describe, expect, it } from 'vitest';
import { osFor } from '../current.js';

describe('what Windows tells the player about a refused open', () => {
    it("WINMEM-07: Windows says an administrator emulator can't be read, and any other refusal with its code", () => {
        const windows = osFor('win32');
        expect(windows.refusalText('retroarch.exe', { refused: 'access-denied', code: 5 })).toBe(
            `retroarch.exe runs as administrator, so GameSlate can't read it. Start it as yourself (not "Run as administrator").`,
        );
        expect(windows.refusalText('retroarch.exe', { refused: 'failed', code: 31 })).toBe(
            "Windows wouldn't open retroarch.exe for reading (error 31)",
        );
        expect(windows.refusalText('retroarch.exe', { refused: 'failed' })).toBe(
            "Windows wouldn't open retroarch.exe for reading (error unknown)",
        );
    });
});

describe('who may identify and read a PC game', () => {
    it('WINGAME-05: only Windows has the two narrow openers', () => {
        expect(osFor('win32').games).toBeDefined();
        expect(osFor('linux').games).toBeUndefined();
    });
});

describe('whether a path names a file, in the OS’s own rules', () => {
    it('SETTINGS-120: Windows ignores case and splits on both separators; Linux compares exactly, on a slash', () => {
        const windows = osFor('win32');
        expect(windows.isFileNamed('Z:\\Games\\RetroArch\\RETROARCH.EXE', 'retroarch.exe')).toBe(
            true,
        );
        expect(windows.isFileNamed('C:/Games/retroarch.exe', 'RetroArch.exe')).toBe(true);
        expect(windows.isFileNamed('C:\\Games\\other.exe', 'retroarch.exe')).toBe(false);
        const linux = osFor('linux');
        expect(linux.isFileNamed('/opt/retroarch/retroarch', 'retroarch')).toBe(true);
        expect(linux.isFileNamed('/opt/retroarch/RetroArch', 'retroarch')).toBe(false);
        expect(linux.isFileNamed('/opt/retroarch/retroarch', 'other')).toBe(false);
    });
});
