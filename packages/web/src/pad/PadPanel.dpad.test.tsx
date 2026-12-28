import { describe, expect, it } from 'vitest';
import { cellOf, row, when } from './padTestCell.js';

describe('PADREF-82: a D-pad pressed in a direction draws and says it', () => {
    const rows = [row('Duck', ['dpad'], { withDirection: 'down' }), { ...row('Walk', ['dpad']) }];
    it('draws the direction as an arrow, not a plain D-pad, and says "D-pad down"', () => {
        const u = cellOf('ps', 'dpad', rows, 'Duck');
        const c = when(u);
        expect(c.querySelectorAll('.oca-note')).toHaveLength(1);
        expect(c.querySelectorAll('.pad-glyph')).toHaveLength(0);
        expect(c.getAttribute('aria-label')).toBe('D-pad down');
    });

    it('keeps the D-pad picture where the row names no direction', () => {
        const c = when(cellOf('ps', 'dpad', rows, 'Walk'));
        expect(c.querySelectorAll('.pad-glyph')).toHaveLength(1);
    });

    it('keeps the line under the use when it only says "D-pad" and a direction was drawn', () => {
        const same = [{ ...row('Duck', ['dpad'], { withDirection: 'down' }), detail: 'D-pad' }];
        expect(cellOf('ps', 'dpad', same, 'Duck').querySelector('.pad-use-detail')).not.toBeNull();
    });
});

describe('PADREF-86: a D-pad direction is said when a button is held with it', () => {
    const rows = [row('Duck', ['dpad'], { withDirection: 'down', with: ['R1'] })];
    it('says "D-pad down plus R1", as the arrow drawn', () => {
        const c = when(cellOf('ps', 'dpad', rows, 'Duck'));
        expect(c.querySelectorAll('.oca-note')).toHaveLength(1);
        expect(c.getAttribute('aria-label')).toBe('D-pad down plus R1');
    });
});

describe('PADREF-80: a held D-pad direction and another held button each have their "+"', () => {
    const rows = [row('Drop', ['Cross'], { with: ['dpad', 'R1'], withDirection: 'down' })];
    it('draws "Cross + arrow + R1", not "Cross + arrow R1"', () => {
        const c = when(cellOf('ps', 'Cross', rows, 'Drop'));
        const parts = [...c.querySelectorAll('.pad-held-one')];
        expect(parts).toHaveLength(2);
        for (const p of parts) expect(p.querySelector('.pad-plus')).not.toBeNull();
        expect(parts[0]?.querySelectorAll('.oca-note')).toHaveLength(1);
        expect(parts[1]?.querySelectorAll('.pad-glyph')).toHaveLength(1);
        expect(c.getAttribute('aria-label')).toBe('Cross plus D-pad down and R1');
    });
});
