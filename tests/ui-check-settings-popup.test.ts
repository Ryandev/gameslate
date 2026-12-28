import { describe, expect, it } from 'vitest';
import { judge } from '../tools/ui-check-settings-popup.mjs';

/* SETTINGS-586: the offline check's judgement of a measure, run here on numbers, since the browser
 * that takes the measure is the Thinkpad's. */

const button = (what: string, [left, right]: [number, number], top: number, h = 44) => ({
    what,
    left,
    right,
    top,
    bottom: top + h,
    h,
});
const base = { inner: 370, popupLeft: 20, viewport: 390 };

describe('SETTINGS-586: the popup-buttons check judges side by side and stacked', () => {
    it('passes two buttons on one row, Cancel left, the action ending on the right edge', () => {
        const m = {
            ...base,
            cancel: button('Cancel', [180, 260], 300),
            action: button('Delete maps', [270, 370], 300),
        };
        expect(judge('390 px', m, false)).toEqual([]);
    });
    it('fails buttons stacked where one row was due, and different heights', () => {
        const stacked = {
            ...base,
            cancel: button('Cancel', [290, 370], 300),
            action: button('Delete maps', [270, 370], 354),
        };
        expect(judge('390 px', stacked, false).join()).toContain('two rows');
        const uneven = {
            ...base,
            cancel: button('Cancel', [180, 260], 300, 44),
            action: button('Delete maps', [270, 370], 300, 52),
        };
        expect(judge('390 px', uneven, false).join()).toContain('heights');
    });
    it('fails an action that is left of Cancel, or off the right edge', () => {
        const swapped = {
            ...base,
            cancel: button('Cancel', [280, 370], 300),
            action: button('Delete maps', [180, 270], 300),
        };
        expect(judge('360 px', swapped, false).length).toBeGreaterThan(0);
    });
    it('passes a long label stacked on the right, and fails it left on one row', () => {
        const stacked = {
            ...base,
            cancel: button('Cancel', [290, 370], 300),
            action: button('Delete every map', [100, 370], 354),
        };
        expect(judge('360 px', stacked, true)).toEqual([]);
        const row = {
            ...base,
            cancel: button('Cancel', [180, 260], 300),
            action: button('Delete every map', [270, 370], 300),
        };
        expect(judge('360 px', row, true).join()).toContain('not stacked');
    });
});
