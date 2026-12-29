import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDeleteLeftovers, clearLeftoversAtStart } from './delete-leftovers.js';

/* What an interrupted delete left, cleared at start (SETTINGS-721), on a real temporary folder. */

let root = '';
let mapsDir = '';
let outside = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-leftovers-'));
    mapsDir = path.join(root, 'maps');
    outside = path.join(root, 'outside');
    fs.mkdirSync(mapsDir);
    fs.mkdirSync(outside);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const put = (file: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
};

describe('clearDeleteLeftovers', () => {
    it('SETTINGS-721: removes a real .deleting-<id> folder with all under it, and leaves a game’s own folder', async () => {
        put(path.join(mapsDir, '.deleting-zelda', 'maps', 'a', 'f.webp'));
        put(path.join(mapsDir, 'zelda', 'manifest.json'));
        await clearDeleteLeftovers(mapsDir, () => undefined);
        expect(fs.readdirSync(mapsDir)).toEqual(['zelda']);
    });

    it('SETTINGS-721: a link, a file and other names are left, and a link’s target is never touched', async () => {
        put(path.join(outside, 'keep.txt'));
        fs.symlinkSync(outside, path.join(mapsDir, '.deleting-linked'), 'dir');
        fs.writeFileSync(path.join(mapsDir, '.deleting-afile'), 'x');
        put(path.join(mapsDir, '.deleting-', 'x.bin'));
        put(path.join(mapsDir, '.deleting-a b', 'x.bin'));
        put(path.join(mapsDir, 'x.deleting-zelda', 'x.bin'));
        await clearDeleteLeftovers(mapsDir, () => undefined);
        const kept = [
            '.deleting-',
            '.deleting-a b',
            '.deleting-afile',
            '.deleting-linked',
            'x.deleting-zelda',
        ];
        expect(fs.readdirSync(mapsDir).sort()).toEqual(kept);
        expect(fs.existsSync(path.join(outside, 'keep.txt'))).toBe(true);
    });

    it('SETTINGS-721: no maps folder is nothing to clear', async () => {
        await expect(
            clearDeleteLeftovers(path.join(root, 'none'), () => undefined),
        ).resolves.toBeUndefined();
    });

    it('SETTINGS-721: at start it clears in the background, and a maps path it can’t read is said, never a crash', async () => {
        put(path.join(mapsDir, '.deleting-zelda', 'x.bin'));
        const lines: string[] = [];
        clearLeftoversAtStart(mapsDir, line => lines.push(line));
        const notAFolder = path.join(root, 'file.txt');
        fs.writeFileSync(notAFolder, 'x');
        clearLeftoversAtStart(notAFolder, line => lines.push(line));
        await vi.waitFor(() => {
            expect(fs.readdirSync(mapsDir)).toEqual([]);
            expect(lines).toHaveLength(1);
        });
        expect(lines[0]).toContain('could not look');
    });

    it('SETTINGS-721: a removal that fails is logged and the folder kept, and the others are still cleared', async () => {
        put(path.join(mapsDir, '.deleting-a', 'held.bin'));
        put(path.join(mapsDir, '.deleting-b', 'x.bin'));
        const real = fs.promises.unlink;
        const spy = vi.spyOn(fs.promises, 'unlink').mockImplementation(async file => {
            if (String(file).endsWith('held.bin'))
                throw Object.assign(new Error('busy'), { code: 'EBUSY' });
            return real(file);
        });
        const lines: string[] = [];
        try {
            await clearDeleteLeftovers(mapsDir, line => lines.push(line));
        } finally {
            spy.mockRestore();
        }
        expect(fs.readdirSync(mapsDir)).toEqual(['.deleting-a']);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain('.deleting-a');
        expect(lines[0]).not.toContain(root);
    });
});
