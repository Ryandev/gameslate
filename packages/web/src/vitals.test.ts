import type { PackData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { state } from './testing/fixtures.js';
import { vitalsFor } from './vitals.js';

function pack(counters: PackData['catalogue']['counters']): PackData {
    return {
        id: 'game',
        title: 'Game',
        world: { unitsPerMeter: 1 },
        catalogue: {
            items: [],
            counters,
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
        },
    };
}

const ZELDA = pack([
    { id: 'healthPct', label: 'Health', role: 'health', max: 100, format: 'percent' },
    { id: 'magicPct', label: 'Magic', role: 'magic', max: 100, format: 'percent' },
    { id: 'rupees', label: 'Rupees' },
]);

describe('vitalsFor', () => {
    it.each([
        [
            'both meters',
            { healthPct: 50, magicPct: 25, rupees: 9 },
            [
                { role: 'health', label: 'Health', pct: 50 },
                { role: 'magic', label: 'Magic', pct: 25 },
            ],
        ],
        [
            'magic untracked (none learned yet): no meter, not an empty one',
            { healthPct: 80 },
            [{ role: 'health', label: 'Health', pct: 80 }],
        ],
        [
            'ITEMS-40: a hacked save past full or below empty is shown as the game holds it',
            { healthPct: 140, magicPct: -5 },
            [
                { role: 'health', label: 'Health', pct: 140 },
                { role: 'magic', label: 'Magic', pct: -5 },
            ],
        ],
    ])('%s', (_, counters, expected) => {
        expect(vitalsFor(ZELDA, state({ counters }))).toEqual(expected);
    });

    it('takes a maximum from another counter, and skips one without a usable maximum', () => {
        const hearts = pack([
            { id: 'hp', label: 'HP', role: 'health', max: 'hpMax' },
            { id: 'mp', label: 'MP', role: 'magic' },
        ]);
        expect(vitalsFor(hearts, state({ counters: { hp: 3, hpMax: 12, mp: 5 } }))).toEqual([
            { role: 'health', label: 'HP', pct: 25 },
        ]);
        expect(vitalsFor(hearts, state({ counters: { hp: 3, hpMax: 0 } }))).toEqual([]);
    });

    it('has nothing without a pack, a state, or vital roles', () => {
        expect(vitalsFor(undefined, state({ counters: { healthPct: 50 } }))).toEqual([]);
        expect(vitalsFor(ZELDA, null)).toEqual([]);
        expect(
            vitalsFor(
                pack([{ id: 'rupees', label: 'Rupees' }]),
                state({ counters: { rupees: 1 } }),
            ),
        ).toEqual([]);
    });
});
