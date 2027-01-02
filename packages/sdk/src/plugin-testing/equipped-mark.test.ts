import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import { equippedMarkProblems } from './equipped-mark.js';
import { newGame } from './play-state.js';

const pack = (grid: boolean): Catalogue => ({
    items: [
        { id: 'sword', label: 'Sword' },
        { id: 'bow', label: 'Bow' },
    ],
    counters: [],
    flagSets: [],
    inventoryLayouts: grid
        ? [{ kind: 'slotGrid', id: 'gear', title: 'Gear grid', columns: 2, slots: ['sword'] }]
        : [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
});

const sample = (equipped: string | null | undefined) => ({
    name: 'in the keep',
    state: { ...newGame(pack(false)), inventory: ['sword', 'bow'], equipped },
});

describe('TEMPLATE-43: equippedMarkProblems', () => {
    it('says nothing for a plain Gear list', () => {
        expect(equippedMarkProblems(pack(false), [sample('sword')])).toEqual([]);
    });

    it('names an equipped item that a slot grid draws', () => {
        expect(equippedMarkProblems(pack(true), [sample('sword')])).toEqual([
            'in the keep: "sword" is equipped, but slot grid "gear" draws it and no page marks it as equipped',
        ]);
    });

    it('says nothing for an item no grid draws, nothing equipped, or equipped left out', () => {
        expect(
            equippedMarkProblems(pack(true), [sample('bow'), sample(null), sample(undefined)]),
        ).toEqual([]);
    });
});
