import { describe, expect, it } from 'vitest';
import { stripCovers, stripUnseen } from '../tools/ui-check-strip.mjs';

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

const box = (top: number, bottom: number) => ({ left: 0, right: 360, top, bottom });

describe('what the rebuild strip covers', () => {
    const strip = box(56, 142);
    const main = box(142, 780);

    it('SHELL-53: a control scrolled up out of the page, behind the strip, is clipped, not covered', () => {
        expect(
            stripCovers(strip, main, [{ name: 'Ask Guide', rect: box(100, 144), inMain: true }]),
        ).toEqual([]);
    });

    it('SHELL-53: a control on the strip is covered, and the page starting under the strip is a fault', () => {
        expect(
            stripCovers(strip, main, [{ name: 'Settings', rect: box(60, 100), inMain: false }]),
        ).toEqual(['Settings']);
        expect(stripCovers(strip, box(100, 780), [])).toEqual([
            'the page, which starts under the strip',
        ]);
    });
});
