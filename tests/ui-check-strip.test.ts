import { describe, expect, it } from 'vitest';
import { stripUnseen } from '../tools/ui-check-strip.mjs';

describe('the rebuild strip must be seen in the demo game with older maps', () => {
    it('SHELL-53: a run that never saw it fails, naming the game', () => {
        expect(stripUnseen(undefined, new Set(), ['2ship2harkinian'])).toEqual([
            'ui-check-strip never saw the rebuild strip in 2ship2harkinian, whose maps are older',
        ]);
    });

    it('SHELL-53: seeing it passes, and a run over some games is excused', () => {
        expect(stripUnseen(undefined, new Set(['2ship2harkinian']), ['2ship2harkinian'])).toEqual(
            [],
        );
        expect(stripUnseen('doom', new Set(), ['2ship2harkinian'])).toEqual([]);
    });
});
