import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seenOnce } from './folder-checks.js';
import { gameFolderRoots } from './game-folders.js';

/* One look asks the disk about each part of a path, and each folder's entries, once
 * (docs/specs/settings.md, SETTINGS-909, #1134). */
describe('SETTINGS-909: a look follows each part of a path once and reads each folder once', () => {
    let home: string;
    beforeEach(() => {
        home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'seen-once-')));
        fs.mkdirSync(path.join(home, 'games', 'a'), { recursive: true });
        fs.mkdirSync(path.join(home, 'games', 'b'), { recursive: true });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        fs.rmSync(home, { recursive: true, force: true });
    });

    it('SETTINGS-909: two folders under one parent ask the disk about the parent once', () => {
        const pc = seenOnce(gameFolderRoots(home, () => {}));
        const spy = vi.spyOn(fs, 'lstatSync');
        pc.host.realFolder(path.join(home, 'games', 'a'));
        pc.host.realFolder(path.join(home, 'games', 'b'));
        const asked = spy.mock.calls.map(call => String(call[0]));
        expect(asked).toContain(path.join(home, 'games', 'a'));
        expect(asked).toContain(path.join(home, 'games', 'b'));
        expect(asked.filter(asking => asking === path.join(home, 'games'))).toHaveLength(1);
        expect(new Set(asked).size).toBe(asked.length);
    });

    it('SETTINGS-909: a link is followed as before, and a folder not made yet is kept as written', () => {
        fs.symlinkSync(path.join(home, 'games'), path.join(home, 'link'));
        const pc = seenOnce(gameFolderRoots(home, () => {}));
        expect(pc.host.realFolder(path.join(home, 'link', 'a'))).toBe(
            path.join(home, 'games', 'a'),
        );
        expect(pc.host.realFolder(path.join(home, 'link', 'later'))).toBe(
            path.join(home, 'games', 'later'),
        );
    });

    it('SETTINGS-909: a folder listed by name and read for its entries is read once', () => {
        const pc = seenOnce(gameFolderRoots(home, () => {}));
        const dir = path.join(home, 'games');
        const spy = vi.spyOn(fs, 'readdirSync');
        expect(pc.host.list(dir)).toEqual(['a', 'b']);
        expect(pc.disk?.entries(dir).map(entry => entry.name)).toEqual(['a', 'b']);
        expect(spy.mock.calls.filter(call => String(call[0]) === dir)).toHaveLength(1);
    });

    it('SETTINGS-909: a folder that is not there lists as null, and a file in the way too', () => {
        fs.writeFileSync(path.join(home, 'file'), '');
        const pc = seenOnce(gameFolderRoots(home, () => {}));
        expect(pc.host.list(path.join(home, 'nothing'))).toBeNull();
        expect(pc.host.list(path.join(home, 'file'))).toBeNull();
    });
});
