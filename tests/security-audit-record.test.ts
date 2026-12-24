import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

/** The cells of each table row, header and rule rows left out. */
function auditRows(markdown: string): string[][] {
    return markdown
        .split('\n')
        .filter(line => line.startsWith('|') && !/^\|\s*(Date\b|-)/.test(line))
        .map(line =>
            line
                .replace(/^\|/, '')
                .replace(/\|\s*$/, '')
                .split('|')
                .map(cell => cell.trim()),
        );
}

const auditDates = (markdown: string): string[] => auditRows(markdown).map(cells => cells[0] ?? '');

describe('the security audit record', () => {
    it('SECREC-01: lists each audit by ISO date, in order, none in the future', () => {
        const dates = auditDates(read('docs/security-audits.md'));
        expect(dates.length).toBeGreaterThan(0);
        for (const d of dates) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(dates).toEqual([...dates].sort());
        const today = new Date().toISOString().slice(0, 10);
        expect(dates.every(d => d <= today)).toBe(true);
    });

    it('SECREC-01: still has the audits of 2026-12-12 and 2026-12-19', () => {
        const dates = auditDates(read('docs/security-audits.md'));
        expect(dates).toContain('2026-12-12');
        expect(dates).toContain('2026-12-19');
    });

    it('SECREC-01: gives each row its findings and where its fixes are', () => {
        const rows = auditRows(read('docs/security-audits.md'));
        expect(rows.length).toBeGreaterThan(0);
        for (const cells of rows) {
            expect(cells).toHaveLength(3);
            expect(cells[1]).not.toBe('');
            expect(cells[2]).not.toBe('');
        }
    });

    it('SECREC-01: keeps the Cadence paragraph', () => {
        expect(read('docs/security-audits.md').split('\n')).toContainEqual(
            expect.stringMatching(/^Cadence: /),
        );
    });

    it('SECREC-01: reads a row with no date as a bad one', () => {
        expect(auditDates('| Date | F |\n|---|---|\n| soon | x |\n| 2026-12-12 | y |')).toEqual([
            'soon',
            '2026-12-12',
        ]);
    });

    it('SECREC-01: reads an empty cell as empty', () => {
        expect(auditRows('| Date | F | W |\n|---|---|---|\n| 2026-12-12 |  | w |')).toEqual([
            ['2026-12-12', '', 'w'],
        ]);
    });
});
