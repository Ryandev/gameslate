import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSET_LIMITS, InputSet } from './asset-sandbox.js';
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

    it('keeps live code to a quarter of a second', () => {
        expect(SANDBOX_LIMITS.callMs).toBe(250);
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
});
