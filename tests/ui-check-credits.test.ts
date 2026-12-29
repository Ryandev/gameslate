import { describe, expect, it } from 'vitest';
import { pluginRowProblem } from '../tools/ui-check-credits-judge.mjs';

/* SETTINGS-824, THEME-05: the judge of tools/ui-check-credits.mjs for About's plugin rows fails, on
 * made-up measurements, where the row's link (not only the list item around it) is not a finger tall. */

describe('ui-check-credits: About plugin rows', () => {
    it('SETTINGS-824: passes a link 56 px tall in a row 56 px tall', () => {
        expect(pluginRowProblem('N64', { link: 56, item: 56 })).toBeNull();
    });
    it('SETTINGS-824: fails a link 16 px tall even where the item around it is tall enough', () => {
        expect(pluginRowProblem('N64', { link: 16, item: 56 })).toContain('N64');
    });
    it('SETTINGS-824: fails a link 43 px tall', () => {
        expect(pluginRowProblem('N64', { link: 43, item: 80 })).toContain('43');
    });
    it('SETTINGS-824: fails a link that was never measured', () => {
        expect(pluginRowProblem('N64', { link: null, item: 56 })).toContain('no link');
    });
});
