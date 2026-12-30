import { describe, expect, it } from 'vitest';
import { ASSET_LIMITS, BytesInputSet, inputReadBudget } from './asset-sandbox.js';

const input = (n = 10) =>
    new BytesInputSet([{ name: 'a.wad', bytes: new Uint8Array(n).map((_, i) => i) }]);

describe('BytesInputSet', () => {
    it('DEMO-07: shows the plugin handles, names and sizes, never the bytes, and reads a range', () => {
        const set = input();
        expect(set.describe()).toEqual([{ handle: 1, name: 'a.wad', size: 10 }]);
        expect([...set.read(1, 3, 4)]).toEqual([3, 4, 5, 6]);
    });

    it('DEMO-07: refuses a read past the end, a fractional or negative range, and an unknown handle', () => {
        const set = input();
        expect(() => set.read(1, 8, 4)).toThrow(/past the end of a.wad/);
        expect(() => set.read(1, 0.5, 1)).toThrow(/whole-number/);
        expect(() => set.read(1, -1, 1)).toThrow(/whole-number/);
        expect(() => set.read(2, 0, 1)).toThrow(/no such input/);
    });

    it("DEMO-07: holds the daemon's read budget (SETTINGS-64): over it, the read is refused and the reason kept", () => {
        /* read whole each time, 1 MiB: in 10-byte reads the budget took millions of them, past the
         * time limit in the mutation run, which counts every call (#1121) */
        const size = 1024 * 1024;
        const set = input(size);
        const reads = Math.ceil(inputReadBudget(size) / size) + 1;
        let refused: unknown;
        try {
            for (let i = 0; i < reads; i++) set.read(1, 0, size);
        } catch (e) {
            refused = e;
        }
        expect(String(refused)).toMatch(new RegExp(`${ASSET_LIMITS.inputReadPasses} times over`));
        expect(set.budgetBroken).toMatch(/read budget/);
    });

    it('DEMO-07: two inputs with one name are refused', () => {
        const bytes = new Uint8Array(1);
        expect(
            () =>
                new BytesInputSet([
                    { name: 'a', bytes },
                    { name: 'a', bytes },
                ]),
        ).toThrow(/two inputs are named a/);
    });

    it("DEMO-07: a file may not take the name of one of the core's own inputs", () => {
        const bytes = new Uint8Array(1);
        expect(
            () =>
                new BytesInputSet(
                    [{ name: 'registry/manifest.json', bytes }],
                    ['registry/manifest.json'],
                ),
        ).toThrow(/one of the core's own inputs/);
        expect(
            () => new BytesInputSet([{ name: 'a', bytes }], ['registry/manifest.json']),
        ).not.toThrow();
    });
});
