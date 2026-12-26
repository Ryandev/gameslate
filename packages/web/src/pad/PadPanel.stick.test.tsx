import { describe, expect, it } from 'vitest';
import { caption, cellOf, row } from './padTestCell.js';

describe('PADREF-81: moving a stick is no tap, a click of it is', () => {
    for (const [pad, stick] of [
        ['ps', 'L3'],
        ['xbox', 'L3'],
    ] as const) {
        it(`${pad}: ${stick} moved has no "single tap"; pressed in keeps it`, () => {
            const rows = [row('Walk', [stick]), row('Click', [stick], { when: ['pressed in'] })];
            expect(caption(cellOf(pad, stick, rows, 'Walk'))).toBeNull();
            expect(caption(cellOf(pad, stick, rows, 'Click'))).toContain('single tap');
        });
    }
});
