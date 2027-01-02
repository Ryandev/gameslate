import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import { equippedMarkProblems } from './equipped-mark.js';
import { newGame } from './play-state.js';

const pack = (grid: boolean): Catalogue => ({
    items: [
        { id: 'sword', label: 'Sword' },
        { id: 'bow', label: 'Bow' },
        { id: 'axe', label: 'Axe' },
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

const sample = (equipped: string | null | undefined, inventory = ['sword', 'bow']) => ({
    name: 'in the keep',
    state: { ...newGame(pack(false)), inventory, equipped },
});

/* a slot grid draws the mark itself (ITEMS-115), so a grid's item is no longer a problem */
describe('TEMPLATE-43: equippedMarkProblems', () => {
    it('says nothing for an item a slot grid draws, which marks it with a rim', () => {
        expect(equippedMarkProblems(pack(true), [sample('sword')])).toEqual([]);
    });

    it('says nothing for an item in the plain Gear list', () => {
        expect(equippedMarkProblems(pack(false), [sample('bow')])).toEqual([]);
    });

    it('names an equipped item no page draws: in no slot grid, and not in the inventory', () => {
        expect(equippedMarkProblems(pack(true), [sample('axe')])).toEqual([
            'in the keep: "axe" is equipped, but no slot grid draws it and the inventory does not list it, so no page marks it',
        ]);
    });

    it('says nothing when nothing is equipped or the field is left out', () => {
        expect(equippedMarkProblems(pack(true), [sample(null), sample(undefined)])).toEqual([]);
    });

    it('does not take an unread inventory for a held item', () => {
        const { inventory: _unread, ...noInventory } = newGame(pack(false));
        expect(
            equippedMarkProblems(pack(false), [
                { name: 'menu', state: { ...noInventory, equipped: 'axe' } },
            ]),
        ).toEqual([
            'menu: "axe" is equipped, but no slot grid draws it and the inventory does not list it, so no page marks it',
        ]);
    });
});
