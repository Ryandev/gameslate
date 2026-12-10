import { describe, expect, it } from 'vitest';
import { slotGridColumns } from './slot-columns.js';

describe('slotGridColumns', () => {
    it("ITEMS-11: a short row takes only its slots' columns, each a full row's width", () => {
        expect(slotGridColumns(3, 2)).toBe(
            'repeat(2, min(var(--slot-max), calc((100% - 2 * var(--slot-gap)) / 3)))',
        );
    });

    it("a full or longer grid keeps the layout's columns, and an empty one keeps one", () => {
        expect(slotGridColumns(3, 3)).toBe(
            'repeat(3, min(var(--slot-max), calc((100% - 2 * var(--slot-gap)) / 3)))',
        );
        expect(slotGridColumns(6, 19)).toMatch(/^repeat\(6, .* \/ 6\)\)\)$/);
        expect(slotGridColumns(6, 0)).toMatch(/^repeat\(1, .* \/ 6\)\)\)$/);
    });
});
