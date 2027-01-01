import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue/catalogue-schema.js';
import { repeatedCountWarnings } from './count-repeats.js';

const base: Catalogue = {
    items: [],
    counters: [
        { id: 'hp', label: 'HP', role: 'health', max: 'hpMax' },
        { id: 'hpMax', label: 'Max HP' },
        { id: 'mp', label: 'MP', role: 'magic' },
        { id: 'keys', label: 'Keys', role: 'keys' },
        { id: 'gold', label: 'Gold' },
        { id: 'stars', label: 'Stars' },
    ],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    flagSets: [],
    reference: [],
    chips: [],
    pinRules: [],
};

const withLayouts = (row: string[], ...layouts: string[][]): Catalogue => ({
    ...base,
    counterRow: row.map(counter => ({ kind: 'count', counter, label: counter })),
    inventoryLayouts: layouts.map((counters, i) => ({
        kind: 'counters',
        id: `l${i}`,
        title: `L${i}`,
        counters,
    })),
});

describe('ITEMS-26: a count the Inventory tab would show twice is a warning', () => {
    it.each([
        ['nothing repeated', withLayouts(['stars'], ['gold', 'keys', 'hpMax']), []],
        [
            'the counter row and a layout',
            withLayouts(['gold'], ['gold']),
            ['counter "gold" is in the counter row and in layout l0'],
        ],
        [
            'health in a layout',
            withLayouts([], ['hp']),
            ['counter "hp" is in the vitals bar and in layout l0'],
        ],
        [
            'magic in a layout',
            withLayouts([], ['mp']),
            ['counter "mp" is in the vitals bar and in layout l0'],
        ],
        [
            'two layouts',
            withLayouts([], ['gold'], ['stars', 'gold']),
            ['counter "gold" is in layouts l0 and l1'],
        ],
    ])('%s', (_, cat, want) => expect(repeatedCountWarnings(cat)).toEqual(want));
});
