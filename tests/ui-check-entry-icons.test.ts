import { describe, expect, it } from 'vitest';
import { ROW_ICON, withCheckActors, widthsMatch } from '../tools/ui-check-entry-icons.mjs';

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

describe('QUEST-08: the check finds the entry picture in whatever image format the game built', () => {
    it('names the picture by its address up to the extension, so png and webp are both found', () => {
        expect(ROW_ICON).toContain('/icons/ui_check_entry_icon."');
        expect(ROW_ICON).not.toMatch(/webp|png/);
    });
});
