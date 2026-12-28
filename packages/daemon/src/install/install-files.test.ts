import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileInUseError } from '../config/replace-file.js';
import {
    currentDir,
    hiddenPresets,
    keptDir,
    swapIn,
    swapWithKept,
    undoSwapIn,
} from './install-files.js';

describe('hiddenPresets', () => {
    const isHidden = hiddenPresets('/home/user/.local/share/gameslate/installed', new Set(['n64']));
    it.each([
        ['a hidden preset', 'n64', '/opt/gameslate/plugins/n64', true],
        ['a preset not hidden', 'idtech1', '/opt/gameslate/plugins/idtech1', false],
        [
            'an install with a hidden id',
            'n64',
            '/home/user/.local/share/gameslate/installed/plugins/n64',
            false,
        ],
        [
            'the same, by a path with a trailing slash',
            'n64',
            '/home/user/.local/share/gameslate/installed/plugins/n64/',
            false,
        ],
        [
            'an install, by a path that is not normalised',
            'n64',
            '/home/user/.local/share/gameslate/installed/x/../plugins/n64',
            false,
        ],
        [
            'a preset deeper under the install folder',
            'n64',
            '/home/user/.local/share/gameslate/installed/plugins/x/n64',
            true,
        ],
    ])('%s: %s', (_what, id, dir, want) => {
        expect(isHidden({ manifest: { id }, dir })).toBe(want);
    });
});

/* the folder moves behind installs and rollbacks, with a rename that Windows refuses while a page
 * reads the folder (ASSETS-64) */
describe('the folder moves wait out a folder in use', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });

    function writeVersion(dir: string, text: string): void {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'file.txt'), text);
    }
    const read = (dir: string) => fs.readFileSync(path.join(dir, 'file.txt'), 'utf8');

    function setup(): string {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-files-'));
        dirs.push(root);
        writeVersion(currentDir(root, 'p'), 'now');
        writeVersion(keptDir(root, 'p'), 'before');
        return root;
    }

    /* a rename in which a move `refuse` names is refused with the code it gives */
    function renames(refuse: (from: string, to: string) => string | undefined) {
        const rename = (from: string, to: string): void => {
            const code = refuse(from, to);
            if (code !== undefined) throw Object.assign(new Error(`${code}: refused`), { code });
            fs.renameSync(from, to);
        };
        return { rename, sleepMs: () => undefined, windows: true };
    }

    it('ASSETS-67: swapWithKept carries on past a folder refused for a moment', () => {
        const root = setup();
        let left = 2;
        const io = renames((_from, to) =>
            to === currentDir(root, 'p') && left-- > 0 ? 'EPERM' : undefined,
        );
        swapWithKept(root, 'p', io);
        expect(read(currentDir(root, 'p'))).toBe('before');
        expect(read(keptDir(root, 'p'))).toBe('now');
    });

    it('ASSETS-67: a kept folder that stays in use leaves the version in use as it was, in plain words', () => {
        const root = setup();
        const io = renames(from => (from === keptDir(root, 'p') ? 'EPERM' : undefined));
        expect(() => swapWithKept(root, 'p', io)).toThrow(FileInUseError);
        expect(read(currentDir(root, 'p'))).toBe('now');
        expect(read(keptDir(root, 'p'))).toBe('before');
    });

    it('ASSETS-67: when the rollback fails too, the first failure is the one reported', () => {
        const root = setup();
        const io = renames((from, to) => {
            if (from === keptDir(root, 'p')) return 'EPERM';
            return to === currentDir(root, 'p') ? 'ENOSPC' : undefined;
        });
        expect(() => swapWithKept(root, 'p', io)).toThrow(FileInUseError);
    });

    it('ASSETS-67: swapIn and undoSwapIn wait out a folder in use too', () => {
        const root = setup();
        const staged = path.join(root, 'staging', 'p');
        writeVersion(staged, 'new');
        let left = 2;
        const io = renames(() => (left-- > 0 ? 'EBUSY' : undefined));
        expect(swapIn(root, staged, 'p', { keep: true, io })).toBe(true);
        expect(read(currentDir(root, 'p'))).toBe('new');
        undoSwapIn(root, 'p', true, io);
        expect(read(currentDir(root, 'p'))).toBe('now');
    });
});
