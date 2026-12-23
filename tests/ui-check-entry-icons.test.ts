import { describe, expect, it } from 'vitest';
import { withCheckActors, widthsMatch } from '../tools/ui-check-entry-icons.mjs';

describe('QUEST-18: the width check of an opened Ref picture against an Enemies picture', () => {
    it.each([
        [224, 224, true],
        [224, 224.5, true],
        [224, 215.328125, false],
        [224, 96, false],
        [0, 0, false],
        [Number.NaN, Number.NaN, false],
        [224, 0, false],
    ])('%f px against %f px: %s', (a, b, same) => {
        expect(widthsMatch(a, b)).toBe(same);
    });

    it("keeps a pack's own actor notes and gives one with none the check's list", () => {
        const own = { file: 'notes/own.json' };
        expect(withCheckActors(own)).toBe(own);
        expect(withCheckActors(undefined).reference?.title).toBe('Check foes');
    });
});
