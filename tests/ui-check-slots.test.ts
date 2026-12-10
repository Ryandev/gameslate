import { describe, expect, it } from 'vitest';
import { idsIn, placeholderPng, slotProblems } from '../tools/ui-check-slots.mjs';

const slot = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, inside: true });
/* a slot whose picture or name runs out of it */
const spilling = (x: number, y: number, w: number, h: number) => ({
    ...slot(x, y, w, h),
    inside: false,
});

describe('slot geometry', () => {
    it('ITEMS-06: passes round slots and wide cards that keep apart', () => {
        expect(
            slotProblems([
                { wide: false, slots: [slot(0, 0, 80, 80), slot(90, 0, 80, 81)] },
                { wide: true, slots: [slot(0, 0, 150, 90)] },
            ]),
        ).toEqual([]);
    });

    it('ITEMS-06: flags a stretched slot, a spill and an overlap', () => {
        expect(
            slotProblems([{ wide: false, slots: [slot(0, 0, 90, 45), spilling(60, 0, 80, 80)] }]),
        ).toEqual([
            'slot 0 is 90x45, not 1:1',
            'slots 0 and 1 overlap',
            "slot 1's content spills out of it",
        ]);
    });

    it('ITEMS-10: flags a slot grown past its cap, square or wide', () => {
        expect(
            slotProblems([
                { wide: false, slots: [slot(0, 0, 96, 96), slot(100, 0, 116, 116)] },
                { wide: true, slots: [slot(0, 0, 160, 96), slot(170, 0, 200, 120)] },
            ]),
        ).toEqual(['slot 1 is 116 px wide, over 96', 'slot 1 is 200 px wide, over 160']);
    });
});

describe('placeholder icons', () => {
    it('makes a PNG of the size asked for', () => {
        const png = placeholderPng(32);
        expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
        expect(png.readUInt32BE(16)).toBe(32);
        expect(png.readUInt32BE(20)).toBe(32);
    });

    it('collects every id-like string in a pack', () => {
        expect([
            ...idsIn({ a: 'hookshot', b: ['song_note_sun', 'Not an id'], c: { d: 3 } }),
        ]).toEqual(['hookshot', 'song_note_sun']);
    });
});
