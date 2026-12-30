import { describe, expect, it } from 'vitest';
import { fakeDisk } from '../testing/fake-windows-disk.js';
import { gameFolderRoots } from './game-folders.js';
import { offDirs } from './switched-off.js';
import { windowsHost } from './windows-rule.js';

describe('offDirs', () => {
    it('FILES-43, GAMEDIR-44: on Windows a saved name that leads nowhere is skipped, and the others still count', () => {
        const home = 'C:\\Users\\Bob';
        const disk = fakeDisk({ folders: [home, `${home}\\Games\\x\\mods`], files: [] });
        const pc = gameFolderRoots(home, () => {}, windowsHost({}, disk));
        /* an agreed folder's name of an earlier start, and one written into the file by hand */
        const saved = ['@0123456789abcdef', 'mods', '~/Games/x/mods', `${home}\\Games\\X`];
        expect(offDirs(saved, pc)).toEqual(['/c:/users/bob/games/x/mods', '/c:/users/bob/games/x']);
    });
});
