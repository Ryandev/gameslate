import { describe, expect, it } from 'vitest';
import { cellOf, row, when } from './padTestCell.js';

describe('PADREF-80: buttons that must all be held are drawn with "+", not "/"', () => {
    const rows = [row('Back', ['L1', 'R1'], { with: ['start', 'select'], when: ['held'] })];
    it('puts "/" between the alternatives and "+" before each button held with them', () => {
        const c = when(cellOf('ps', 'L1', rows, 'Back'));
        expect(c.querySelectorAll('.pad-or')).toHaveLength(1);
        expect(c.querySelectorAll('.pad-plus')).toHaveLength(2);
        expect(c.querySelectorAll('.pad-glyph')).toHaveLength(4);
    });

    it('says the alternatives as "or" and the held buttons as "and"', () => {
        const c = when(cellOf('ps', 'L1', rows, 'Back'));
        expect(c.getAttribute('aria-label')).toContain('L1 or R1 plus Start and Select');
    });
});
