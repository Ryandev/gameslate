import { describe, expect, it } from 'vitest';
import { slotGridColumns } from './slot-columns.js';

describe('slotGridColumns', () => {
    it("ITEMS-11: a short row takes only its slots' columns, so it centres", () => {
        expect(slotGridColumns(3, 2)).toBe('repeat(2, minmax(0, var(--slot-max)))');
    });

    it("a full or longer grid keeps the layout's columns, and an empty one keeps one", () => {
        expect(slotGridColumns(3, 3)).toBe('repeat(3, minmax(0, var(--slot-max)))');
        expect(slotGridColumns(6, 19)).toBe('repeat(6, minmax(0, var(--slot-max)))');
        expect(slotGridColumns(6, 0)).toBe('repeat(1, minmax(0, var(--slot-max)))');
    });
});
