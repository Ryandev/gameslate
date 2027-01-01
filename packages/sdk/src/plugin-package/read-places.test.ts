import { describe, expect, it } from 'vitest';
import { mergedPlaces, readPlaces } from './read-places.js';
import { type ReadPlace } from './read-places-schema.js';

describe('readPlaces (FILES-34, 35)', () => {
    it('FILES-35: keeps a subfolder apart from its folder, and a star as each folder inside', () => {
        expect(
            readPlaces([
                { folder: '~/Games/X', pattern: '*.o2r' },
                { folder: '~/Games/X', pattern: 'mods/*.o2r' },
                { folder: '~/Games/X', pattern: 'mods/*.otr' },
                { folder: '~/Games/X', pattern: '*/*.gdi' },
            ]),
        ).toEqual([
            { folder: '~/Games/X', sub: null, files: ['*.o2r'] },
            { folder: '~/Games/X', sub: 'mods', files: ['*.o2r', '*.otr'] },
            { folder: '~/Games/X', sub: '*', files: ['*.gdi'] },
        ]);
    });

    it('FILES-34: drops no file, whatever the number, and says a repeated one once', () => {
        const pattern = (n: number) => `map${n}.wad`;
        const grants = Array.from({ length: 40 }, (_, n) => ({
            folder: '~/Games/X',
            pattern: pattern(n % 30),
        }));
        const [place, ...rest] = readPlaces(grants);
        expect(rest).toEqual([]);
        expect(place?.files).toEqual(Array.from({ length: 30 }, (_, n) => pattern(n)));
    });
});

describe('mergedPlaces (FILES-37)', () => {
    const at = (here?: boolean) => ({
        folder: '~/a',
        sub: null,
        files: ['x'],
        ...(here === undefined ? {} : { here }),
    });

    it.each([
        [true, false, true],
        [false, true, true],
        [false, false, false],
        [undefined, false, false],
        [undefined, true, true],
        [undefined, undefined, undefined],
    ])('two copies marked %s and %s are one marked %s', (a, b, both) => {
        const merged = mergedPlaces([at(a), at(b)]);
        expect(merged).toHaveLength(1);
        expect(merged[0]?.here).toBe(both);
    });

    it('FILES-43: a folder inside it is off for every copy when it is for one', () => {
        const off = { ...at(true), sub: '*', offInside: true as const };
        const on = { ...at(true), sub: '*' };
        for (const copies of [
            [off, on],
            [on, off],
        ])
            expect(mergedPlaces(copies)).toEqual([off]);
        expect(mergedPlaces([on, on])).toEqual([on]);
    });

    it.each([
        ['empty', 'empty', 'empty'],
        ['empty', 'other', 'other'],
        ['empty', undefined, undefined],
        [undefined, 'empty', undefined],
    ] as const)('FILES-39: unused for %s and for %s is unused for %s', (a, b, both) => {
        const copy = (unused?: 'empty' | 'other') => ({
            ...at(true),
            ...(unused ? { unused } : {}),
        });
        const [merged] = mergedPlaces([copy(a), copy(b)]);
        expect(merged?.here).toBe(true);
        expect(merged?.unused).toBe(both);
    });

    it.each([
        ['folder', 'folder', 'folder'],
        ['game', 'game', 'game'],
        ['folder', 'game', 'game'],
        ['game', 'folder', 'game'],
        ['folder', undefined, undefined],
        [undefined, 'folder', undefined],
    ] as const)('FILES-41: off by its %s and by its %s is off by its %s', (a, b, both) => {
        const copy = (blocked?: ReadPlace['blocked']) => ({
            ...at(false),
            ...(blocked ? { blocked } : {}),
        });
        const [merged] = mergedPlaces([copy(a), copy(b)]);
        expect(merged?.here).toBe(false);
        expect(merged?.blocked).toBe(both);
    });

    it('keeps two folders with one name on screen apart: only the PC’s own name joins them', () => {
        const place = (folder: string) => ({ folder, shown: '…/roms', sub: null, files: ['x'] });
        expect(mergedPlaces([place('@a'), place('@b')])).toHaveLength(2);
    });
});
