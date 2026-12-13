import { describe, expect, it } from 'vitest';
import { ReadBudget } from './read-budget.js';

/* SETTINGS-51: "64 MB a second" holds over any second, not only within fixed windows */
describe('ReadBudget', () => {
    const MB = 1024 * 1024;

    it('SETTINGS-51: refuses reads past the limit in any window, across a fixed window boundary too', () => {
        const budget = new ReadBudget(64 * MB, 1000);
        expect(budget.spend(0, 4 * MB)).toBeNull();
        expect(budget.spend(500, 60 * MB)).toBeNull();
        /* at 1000 the read at 0 has left the window, the one at 500 hasn't: 4 MB fits, 8 doesn't */
        expect(budget.spend(1000, 8 * MB)).toBe(68 * MB);
        expect(budget.spend(1000, 4 * MB)).toBeNull();
        expect(budget.spend(1499, 1)).toBe(64 * MB + 1);
        /* at 1500 the read at 500 has left: 60 MB free again */
        expect(budget.spend(1500, 60 * MB)).toBeNull();
    });

    it('counts many reads in one millisecond as one entry, and a refused read not at all', () => {
        const budget = new ReadBudget(10, 1000);
        for (let i = 0; i < 10; i++) expect(budget.spend(7, 1)).toBeNull();
        expect(budget.spend(7, 1)).toBe(11);
        expect(budget.spend(1007, 10)).toBeNull();
    });
});
