import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

/** The first cell of each table row, header and rule rows left out. */
function auditDates(markdown: string): string[] {
    return markdown
        .split('\n')
        .filter(line => line.startsWith('|') && !/^\|\s*(Date\b|-)/.test(line))
        .map(line => /^\|\s*([^|\s]*)\s*\|/.exec(line)?.[1] ?? '');
}

describe('the security audit record', () => {
    it('SECREC-01: lists each audit by ISO date, in order, none in the future', () => {
        const dates = auditDates(read('docs/security-audits.md'));
        expect(dates.length).toBeGreaterThan(0);
        for (const d of dates) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(dates).toEqual([...dates].sort());
        const today = new Date().toISOString().slice(0, 10);
        expect(dates.every(d => d <= today)).toBe(true);
    });

    it('SECREC-01: reads a row with no date as a bad one', () => {
        expect(auditDates('| Date | F |\n|---|---|\n| soon | x |\n| 2026-12-12 | y |')).toEqual([
            'soon',
            '2026-12-12',
        ]);
    });
});
