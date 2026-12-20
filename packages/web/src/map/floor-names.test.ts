import { describe, expect, it } from 'vitest';
import { floorButtonLabels, floorsNamedAsButtons } from './floor-names.js';

/* MAP-15: a floor button drops the place's name when the floor's name starts with it. */

const floors = (...names: string[]) => names.map(name => ({ name }));

describe('floorButtonLabels', () => {
    it.each([
        ['a hyphen', ['Wine Cellar - East Wing', 'Wine Cellar - Stairs'], ['East Wing', 'Stairs']],
        [
            'an en dash',
            ['Wine Cellar – East Wing', 'Wine Cellar – Stairs'],
            ['East Wing', 'Stairs'],
        ],
        [
            'an em dash',
            ['Wine Cellar — East Wing', 'Wine Cellar — Stairs'],
            ['East Wing', 'Stairs'],
        ],
        ['a colon', ['Wine Cellar: East Wing', 'Wine Cellar: Stairs'], ['East Wing', 'Stairs']],
        [
            'another case',
            ['WINE CELLAR - East Wing', 'wine cellar - Stairs'],
            ['East Wing', 'Stairs'],
        ],
        [
            'spaces left over',
            ['Wine Cellar -   East Wing  ', 'Wine Cellar - Stairs'],
            ['East Wing', 'Stairs'],
        ],
        ['no prefix', ['Floor 1', 'Floor 2'], ['Floor 1', 'Floor 2']],
        ['some with it, some without', ['Wine Cellar - East Wing', 'Roof'], ['East Wing', 'Roof']],
        [
            'the place alone (no separator)',
            ['Wine Cellar', 'Wine Cellar - Stairs'],
            ['Wine Cellar', 'Stairs'],
        ],
        [
            'the place without a separator after it',
            ['Wine Cellars', 'Wine Cellar-Stairs'],
            ['Wine Cellars', 'Wine Cellar-Stairs'],
        ],
        [
            'nothing after the separator',
            ['Wine Cellar - ', 'Wine Cellar - Stairs'],
            ['Wine Cellar - ', 'Stairs'],
        ],
        [
            'two floors left alike',
            ['Wine Cellar - Stairs', 'Stairs'],
            ['Wine Cellar - Stairs', 'Stairs'],
        ],
        [
            'two floors left alike in another case',
            ['Wine Cellar - Stairs', 'Wine Cellar: STAIRS'],
            ['Wine Cellar - Stairs', 'Wine Cellar: STAIRS'],
        ],
    ])('MAP-15: %s', (_, names, want) => {
        expect(floorButtonLabels(floors(...names), 'Wine Cellar')).toEqual(want);
    });

    it.each([
        [
            'the rest in brackets (Chrono Cross)',
            ['Arni Village (Room 27)', 'arni village (Room 28)'],
            ['Room 27', 'Room 28'],
        ],
        [
            'brackets that are not the whole rest',
            ['Arni Village (Room 27) East', 'Arni Village ()'],
            ['Arni Village (Room 27) East', 'Arni Village ()'],
        ],
    ])('MAP-15: %s', (_, names, want) => {
        expect(floorButtonLabels(floors(...names), 'Arni Village')).toEqual(want);
    });

    /* Regression (review): the prefix was matched lowercased and sliced by the lowercased length,
     * but "İ" lowercases to two code units, so the rest lost a letter and nothing was stripped */
    it('MAP-15: a place whose name changes length when lowercased ("İ")', () => {
        expect(
            floorButtonLabels(floors('İzmir Keep - Gate', 'İZMIR KEEP - Tower'), 'İzmir Keep'),
        ).toEqual(['Gate', 'Tower']);
    });

    it('MAP-15: a place with no name strips nothing', () => {
        expect(floorButtonLabels(floors(' - East Wing', 'Stairs'), '')).toEqual([
            ' - East Wing',
            'Stairs',
        ]);
    });
});

describe('floor levels', () => {
    const lv = (name: string, ...levels: string[]) => ({ name, levels });

    it('MAP-37: a floor that gives levels shows its own level, whatever its name says', () => {
        expect(
            floorButtonLabels(
                [
                    lv('Wine Cellar - Gallows', 'Lea Monde', 'Wine Cellar', 'Gallows'),
                    lv('Wine Cellar - Vault', 'Lea Monde', 'Wine Cellar', 'Vault'),
                ],
                'Wine Cellar',
            ),
        ).toEqual(['Gallows', 'Vault']);
    });

    it('MAP-40: levels replace the guess, and a floor with none keeps the stripping fallback', () => {
        /* the name would be stripped to "Stairs"; the level the pack gave wins */
        expect(
            floorButtonLabels(
                [
                    lv('Wine Cellar - Stairs', 'Wine Cellar', 'Stairwell'),
                    { name: 'Wine Cellar - Roof' },
                ],
                'Wine Cellar',
            ),
        ).toEqual(['Stairwell', 'Roof']);
    });

    it('MAP-37: two floors with one own level each say the level above too', () => {
        expect(
            floorButtonLabels(
                [
                    lv('F2 East', 'Keep', 'East Wing', 'Floor 2'),
                    lv('F2 West', 'Keep', 'West Wing', 'Floor 2'),
                ],
                'Keep',
            ),
        ).toEqual(['East Wing › Floor 2', 'West Wing › Floor 2']);
    });

    it('MAP-37: tags and messages name a floor as its button does', () => {
        expect(
            floorsNamedAsButtons(
                [{ id: 'a', ...lv('Gallows (old)', 'Wine Cellar', 'Gallows') }],
                'x',
            ),
        ).toEqual([{ id: 'a', name: 'Gallows', levels: ['Wine Cellar', 'Gallows'] }]);
    });
});

describe('floorsNamedAsButtons', () => {
    it('MAP-13, MAP-14: names each floor as its button does, keeping the rest of it', () => {
        const named = floorsNamedAsButtons(
            [
                { id: 'a', name: 'Wine Cellar - Gallows' },
                { id: 'b', name: 'Wine Cellar - Stairs' },
            ],
            'Wine Cellar',
        );
        expect(named).toEqual([
            { id: 'a', name: 'Gallows' },
            { id: 'b', name: 'Stairs' },
        ]);
    });
});
