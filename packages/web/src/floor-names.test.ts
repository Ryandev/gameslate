import { describe, expect, it } from 'vitest';
import { floorButtonLabels } from './floor-names.js';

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

    it('MAP-15: a place with no name strips nothing', () => {
        expect(floorButtonLabels(floors(' - East Wing', 'Stairs'), '')).toEqual([
            ' - East Wing',
            'Stairs',
        ]);
    });
});
