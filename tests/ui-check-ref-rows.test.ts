import { describe, expect, it } from 'vitest';
import { rowProblems } from '../tools/ui-check-ref-rows.mjs';

const list = { left: 20, width: 1000 };

describe('rowProblems', () => {
    it('QUEST-19: entries one per row at full width are fine', () => {
        const rows = [20, 20, 20].map(left => ({ left, width: 1000 }));
        expect(rowProblems([{ title: 'Items', list, rows }])).toEqual([]);
    });

    it('QUEST-19: three columns of an auto-fill grid (the old CSS) are reported', () => {
        const rows = [20, 350, 680, 20].map(left => ({ left, width: 320 }));
        const problems = rowProblems([{ title: 'Story', list, rows }]);
        expect(problems[0]).toContain('3 different x');
        expect(problems.length).toBeGreaterThan(1);
    });
});
