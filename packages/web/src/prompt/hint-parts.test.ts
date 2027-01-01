import { describe, expect, it } from 'vitest';
import type { FilteredHint } from '@mabelguide/sdk';
import { EVERYTHING_SCOPE, type SpoilerScope } from '../spoilers/spoiler-scope.js';
import { hintForLevel } from './hint-parts.js';

/* SPOILERS-15 (#1422): a written hint's parts, cut at the first that names something unseen */

const at = (level: SpoilerScope['level']): SpoilerScope => ({
    ...EVERYTHING_SCOPE,
    level,
    namesUnseen: text => text.includes('Deep Cave'),
});
const hint = (tiers: FilteredHint['availableTiers'], reveals: string[] = []): FilteredHint => ({
    id: 'h',
    reveals,
    isPlotSpoiler: false,
    availableTiers: tiers,
});
const THREE = { 1: 'Look behind the fall.', 2: 'Try the Deep Cave.', 3: 'Go on in.' };

describe('hintForLevel', () => {
    it('gives nothing at "Only what I\'ve found"', () => {
        expect(hintForLevel(at('found'), hint(THREE))).toBeNull();
    });

    it('keeps the parts before the first that names something unseen, and drops the rest, later ones too', () => {
        expect(hintForLevel(at('left'), hint(THREE))?.availableTiers).toEqual({
            1: 'Look behind the fall.',
        });
        expect(
            hintForLevel(at('left'), hint({ ...THREE, 3: 'Deep Cave, inside.' }))?.availableTiers,
        ).toEqual({ 1: THREE[1] });
    });

    it('keeps two parts where only the third names it', () => {
        const third = hint({ 1: 'One.', 2: 'Two.', 3: 'Deep Cave.' });
        expect(hintForLevel(at('left'), third)?.availableTiers).toEqual({ 1: 'One.', 2: 'Two.' });
    });

    it('leaves out a hint whose first part, or whose own fields, name it', () => {
        expect(hintForLevel(at('left'), hint({ 1: 'Enter the Deep Cave.' }))).toBeNull();
        expect(hintForLevel(at('left'), hint(THREE, ['Deep Cave']))).toBeNull();
    });

    it('keeps every part where the level shows all', () => {
        const all = hint(THREE);
        expect(hintForLevel({ ...EVERYTHING_SCOPE, level: 'all' }, all)).toBe(all);
    });
});
