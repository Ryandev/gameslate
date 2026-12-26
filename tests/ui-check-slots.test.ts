import { describe, expect, it } from 'vitest';
import { idsIn, placeholderPng, slotProblems, tileProblems } from '../tools/ui-check-slots.mjs';

const slot = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, inside: true });
/* a grid laid out as declared: room for `columns` slots of up to 200 px across 1000 px */
const grid = (wide: boolean, slots: ReturnType<typeof slot>[]) => ({
    wide,
    columns: 4,
    contentWidth: 1000,
    gap: 10,
    slots,
});
/* a slot whose picture or name runs out of it */
const spilling = (x: number, y: number, w: number, h: number) => ({
    ...slot(x, y, w, h),
    inside: false,
});

describe('slot geometry', () => {
    it('ITEMS-06: passes round slots and wide cards that keep apart', () => {
        expect(
            slotProblems([
                grid(false, [slot(0, 0, 80, 80), slot(90, 0, 80, 81)]),
                grid(true, [slot(0, 0, 150, 90)]),
            ]),
        ).toEqual([]);
    });

    it('ITEMS-06: flags a stretched slot, a spill and an overlap', () => {
        expect(slotProblems([grid(false, [slot(0, 0, 90, 45), spilling(60, 0, 80, 80)])])).toEqual([
            'slot 0 is 90x45, not 1:1',
            'slots 0 and 1 overlap',
            "slot 1's content spills out of it",
        ]);
    });

    it('ITEMS-10: flags a slot grown past its cap, square or wide', () => {
        expect(
            slotProblems([
                grid(false, [slot(0, 0, 96, 96), slot(100, 0, 116, 116)]),
                grid(true, [slot(0, 0, 160, 96), slot(170, 0, 200, 120)]),
            ]),
        ).toEqual(['slot 1 is 116 px wide, over 96', 'slot 1 is 200 px wide, over 160']);
    });

    it("ITEMS-11: flags a slot wider than a full row's, however few the row holds", () => {
        /* 3 columns across 300 px with 10 px gaps: a full row's slot is 93⅓ px, under the 96 cap */
        const row = (w: number) => ({
            wide: false,
            columns: 3,
            contentWidth: 300,
            gap: 10,
            slots: [slot(0, 0, w, w)],
        });
        expect(slotProblems([row(93)])).toEqual([]);
        expect(slotProblems([row(95.5)])).toEqual(["slot 0 is 96 px wide, over a full row's 93"]);
    });

    it('ITEMS-11: says so when a grid has no column count, instead of skipping the check', () => {
        expect(slotProblems([{ wide: false, slots: [slot(0, 0, 80, 80)] }])).toEqual([
            'a slot grid has no data-columns',
        ]);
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

describe('picture tiles, which a manual draws in place of slots', () => {
    const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    const tile = (x: number, name = 'Bombs') => ({
        ...box(x, 0, 80, 110),
        name,
        pic: { ...box(x + 5, 5, 70, 70), loaded: true },
        label: box(x + 5, 80, 70, 25),
    });

    it('REFMAN-31: passes tiles that keep apart and hold their picture and name', () =>
        expect(tileProblems([tile(0), tile(90)])).toEqual([]));

    it('REFMAN-31: passes a "?" and a thing with no picture built', () =>
        expect(
            tileProblems([
                { ...tile(0), pic: null },
                { ...tile(90, '?'), pic: null, label: null },
            ]),
        ).toEqual([]));

    it('REFMAN-31: flags a spill, an overlap, a name on its picture, no name and no picture drawn', () => {
        const bad = tile(0);
        expect(tileProblems([{ ...bad, label: box(5, 80, 120, 25) }])).toEqual([
            'tile 0 ("Bombs")\'s content spills out of it',
        ]);
        expect(tileProblems([bad, tile(40)])).toEqual(['tiles 0 and 1 overlap']);
        expect(tileProblems([{ ...bad, label: box(5, 60, 70, 25) }])).toEqual([
            'tile 0 ("Bombs")\'s name lies on its picture',
        ]);
        expect(tileProblems([tile(0, '')])).toEqual(['tile 0 has no name']);
        expect(tileProblems([{ ...bad, pic: { ...bad.pic, loaded: false } }])).toEqual([
            'tile 0 ("Bombs")\'s picture didn\'t draw',
        ]);
    });
});
