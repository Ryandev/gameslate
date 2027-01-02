import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ASSET_LIMITS, InputSet, inputReadBudget, realpathAsChecked } from './asset-sandbox.js';
import { SANDBOX_LIMITS } from './live-sandbox.js';

/*
 * The two sandboxes' time budgets, pinned. Asset extraction runs in a worker thread, so its budget
 * only guards against a plugin that never returns: big map layers need minutes in the interpreter.
 * Live code runs on the daemon's thread every poll, so its budget stays tight.
 */

describe('sandbox time budgets', () => {
    it('gives an asset minutes', () => {
        expect(ASSET_LIMITS.callMs).toBeGreaterThanOrEqual(10 * 60 * 1000);
    });

    it('keeps live code to a quarter of a second, and a poll to one second', () => {
        expect(SANDBOX_LIMITS.callMs).toBe(250);
        expect(SANDBOX_LIMITS.callWallMs).toBe(2000);
        expect(SANDBOX_LIMITS.pollMs).toBe(1000);
        expect(SANDBOX_LIMITS.pollWallMs).toBe(3000);
    });
});

/* Review fix: a file that couldn't be opened left the ones before it open, every build attempt. */
describe('InputSet', () => {
    it('closes the files it opened when a later one fails to open', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        const ok = path.join(dir, 'a.bin');
        fs.writeFileSync(ok, 'x');
        const before = fs.readdirSync('/proc/self/fd').length;
        expect(() => new InputSet([ok, ok, path.join(dir, 'gone.bin')])).toThrow(/ENOENT/);
        expect(fs.readdirSync('/proc/self/fd').length).toBe(before);
    });

    /* a player's file can't stand in for a download the core checked against its sha256 */
    it("refuses a picked file named like one of the core's inputs", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        fs.mkdirSync(path.join(dir, 'downloads'));
        const picked = path.join(dir, 'downloads', 'source');
        fs.writeFileSync(picked, 'x');
        const checked = path.join(dir, 'checked.bin');
        fs.writeFileSync(checked, 'y');
        const named = [{ path: checked, name: 'downloads/source' }];
        const before = fs.readdirSync('/proc/self/fd').length;
        expect(() => new InputSet([picked], dir, named)).toThrow(
            /downloads\/source.*one of the core's own inputs/,
        );
        expect(fs.readdirSync('/proc/self/fd').length).toBe(before);
        expect(new InputSet([checked], dir, named).describe().map(f => f.name)).toEqual([
            'checked.bin',
            'downloads/source',
        ]);
    });

    /* review 2026-12-12: a file listed as plain could be swapped for a link before it opened */
    it("SETTINGS-42: refuses a picked folder's file that is a link when it opens", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        const secret = path.join(dir, 'secret');
        fs.writeFileSync(secret, 'key');
        fs.mkdirSync(path.join(dir, 'game'));
        const swapped = path.join(dir, 'game', 'rom.z64');
        fs.symlinkSync(secret, swapped);
        const before = fs.readdirSync('/proc/self/fd').length;
        expect(() => new InputSet([swapped], path.join(dir, 'game'))).toThrow(
            /rom\.z64 is a link now/,
        );
        expect(fs.readdirSync('/proc/self/fd').length).toBe(before);
    });

    /* review 2026-12-12: a folder swapped for a link between the check and the open */
    it('SETTINGS-42: refuses a file whose folder leads elsewhere than when it was checked', () => {
        const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-')));
        const game = path.join(dir, 'game');
        fs.mkdirSync(path.join(game, 'mods'), { recursive: true });
        fs.writeFileSync(path.join(game, 'mods', 'hd.o2r'), 'x');
        const file = path.join(game, 'mods', 'hd.o2r');
        const checked = { [game]: game, [path.join(game, 'mods')]: path.join(game, 'mods') };
        new InputSet([file], game, [], checked).close();
        fs.renameSync(path.join(game, 'mods'), path.join(dir, 'secret'));
        fs.symlinkSync(path.join(dir, 'secret'), path.join(game, 'mods'));
        expect(() => new InputSet([file], game, [], checked)).toThrow(
            /mods leads elsewhere since it was checked/,
        );
        expect(() => new InputSet([path.join(dir, 'secret', 'hd.o2r')], game, [], checked)).toThrow(
            /isn't in a folder the core checked/,
        );
    });

    it("WINDOWS-09: on Windows a folder is checked again by Windows' own resolution, as it was judged", () => {
        const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-')));
        /* Windows' resolution gives the long name in the folder's own case; the JS walk doesn't */
        const native = vi
            .spyOn(fs.realpathSync, 'native')
            .mockImplementation(() => 'C:\\Users\\Bob\\Games');
        try {
            expect(realpathAsChecked('c:\\users\\bob\\games', 'win32')).toBe(
                'C:\\Users\\Bob\\Games',
            );
            expect(realpathAsChecked(dir, 'linux')).toBe(dir);
            expect(native).toHaveBeenCalledTimes(1);
        } finally {
            native.mockRestore();
        }
    });

    /* final review 2026-12-12: a parent swapped between the check and the open, and full paths
     * in the job's error */
    it('SETTINGS-42: refuses a file whose folder was swapped while it opened', () => {
        const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-')));
        const mods = path.join(dir, 'game', 'mods');
        fs.mkdirSync(mods, { recursive: true });
        fs.writeFileSync(path.join(mods, 'hd.o2r'), 'x');
        fs.mkdirSync(path.join(dir, 'secret'));
        fs.writeFileSync(path.join(dir, 'secret', 'hd.o2r'), 'key');
        const original = fs.openSync;
        const open = vi.spyOn(fs, 'openSync').mockImplementation((...args) => {
            fs.renameSync(mods, path.join(dir, 'kept'));
            fs.symlinkSync(path.join(dir, 'secret'), mods);
            fs.renameSync(path.join(dir, 'kept'), path.join(dir, 'game', 'mods-was'));
            open.mockRestore();
            return original(...args);
        });
        const before = fs.readdirSync('/proc/self/fd').length;
        try {
            expect(
                () =>
                    new InputSet([path.join(mods, 'hd.o2r')], path.join(dir, 'game'), [], {
                        [mods]: mods,
                    }),
            ).toThrow(/^hd\.o2r changed while it was opened$/);
        } finally {
            open.mockRestore();
        }
        expect(fs.readdirSync('/proc/self/fd').length).toBe(before);
    });

    it("names only a folder's last part when it's gone since the check", () => {
        const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-')));
        const gone = path.join(dir, 'game', 'mods');
        let thrown = '';
        try {
            new InputSet([path.join(gone, 'hd.o2r')], path.join(dir, 'game'), [], { [gone]: gone });
        } catch (e) {
            thrown = e instanceof Error ? e.message : String(e);
        }
        expect(thrown).toBe("mods can't be read since it was checked (ENOENT)");
        expect(thrown).not.toContain(dir);
    });
});

/* review of 6387e83 (2026-12-16): only callMs bounded how often a plugin swept a file, so with
 * 64 GiB inputs one build could read one again and again, asset after asset */
describe('SETTINGS-64: each input has a read budget', () => {
    it('reads a file up to its budget, then refuses it by name', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inputs-'));
        const sizeBytes = 8 * 1024 * 1024;
        const file = path.join(dir, 'pack.o2r');
        fs.writeFileSync(file, '');
        fs.truncateSync(file, sizeBytes);
        const other = path.join(dir, 'other.o2r');
        fs.writeFileSync(other, 'x');
        const inputs = new InputSet([file, other], dir);
        try {
            const budget = inputReadBudget(sizeBytes);
            expect(budget).toBe(
                ASSET_LIMITS.inputReadPasses * sizeBytes + ASSET_LIMITS.maxReadBytes,
            );
            const whole = new Uint8Array(sizeBytes);
            let readBytes = 0;
            while (readBytes + sizeBytes <= budget) {
                inputs.readInto(1, 0, whole);
                readBytes += sizeBytes;
            }
            const left = budget - readBytes;
            inputs.readInto(1, 0, whole.subarray(0, left));
            expect(inputs.budgetBroken).toBeNull();
            expect(() => inputs.read(1, 0, 1)).toThrow(
                /^pack\.o2r was read more than 3 times over/,
            );
            expect(inputs.budgetBroken).toMatch(/^pack\.o2r /);
            /* each file has its own */
            expect(inputs.read(2, 0, 1)).toEqual(Uint8Array.from([120]));
        } finally {
            inputs.close();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
