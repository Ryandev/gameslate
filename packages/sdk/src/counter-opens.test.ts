import { describe, expect, it } from 'vitest';
import type { Catalogue, CatalogueCounter, CollectibleSet } from './catalogue/catalogue.js';
import { checkCatalogue } from './catalogue/catalogue.js';
import { findCounterChecklist, progressCountProblems } from './counter-opens.js';

const set = (id: string, counter?: string): CollectibleSet => ({
    id,
    title: id,
    noun: id,
    entries: [{ id: 'a', name: 'A' }],
    ...(counter ? { counter } : {}),
});

function catalogue(counters: CatalogueCounter[], collectibles: CollectibleSet[] = []): Catalogue {
    return {
        items: [],
        counters,
        flagSets: [],
        inventoryLayouts: [
            {
                kind: 'counters',
                id: 'progress',
                title: 'Progress',
                counters: counters.map(c => c.id),
            },
        ],
        missions: [],
        collectibles,
        reference: [],
        chips: [],
        pinRules: [],
    };
}

describe('findCounterChecklist (ITEMS-41)', () => {
    it.each([
        [
            'the set it names with opens',
            { id: 'here', label: 'Here', opens: { checklist: 'rooms' } },
            'rooms',
        ],
        ['the set naming it as its counter', { id: 'explored', label: 'Explored' }, 'rooms'],
        ['nothing, when neither', { id: 'gold', label: 'Gold' }, undefined],
    ] as const)('opens %s', (_, counter, expected) => {
        const cat = catalogue(
            [counter, { id: 'explored2', label: 'x' }],
            [set('rooms', 'explored'), set('relics')],
        );
        expect(findCounterChecklist(cat, counter.id)?.id).toBe(expected);
    });

    it('takes opens over the set naming it, so a counter opens the list it says', () => {
        const cat = catalogue(
            [{ id: 'explored', label: 'Explored', opens: { checklist: 'relics' } }],
            [set('rooms', 'explored'), set('relics')],
        );
        expect(findCounterChecklist(cat, 'explored')?.id).toBe('relics');
    });
});

describe('progressCountProblems (ITEMS-42, design rule 12)', () => {
    it.each([
        ['a count with a max that opens nothing', { id: 'c', label: 'C', max: 10 }, 1],
        [
            'one opening a checklist',
            { id: 'c', label: 'C', max: 10, opens: { checklist: 'rooms' } },
            0,
        ],
        ['an amount', { id: 'c', label: 'C', max: 10, amount: true }, 0],
        ['a vital', { id: 'c', label: 'C', max: 10, role: 'health' }, 0],
        ['a magic bar', { id: 'c', label: 'C', max: 10, role: 'magic' }, 0],
        ['an armour bar', { id: 'c', label: 'C', max: 10, role: 'armor' }, 0],
        ['keys (ITEMS-80)', { id: 'c', label: 'C', max: 10, role: 'keys' }, 1],
        ['a time', { id: 'c', label: 'C', max: 10, format: 'duration' }, 0],
        ['time played (ITEMS-99)', { id: 'c', label: 'C', max: 10, format: 'playtime' }, 0],
        ['a count with no whole', { id: 'c', label: 'C' }, 0],
    ] as const)('%s: %i problems', (_, counter, n) => {
        expect(progressCountProblems(catalogue([counter], [set('rooms')]))).toHaveLength(n);
    });

    it('asks it of the counter row too, and not of a counter Items never draws', () => {
        const cat: Catalogue = {
            ...catalogue([{ id: 'x', label: 'X' }]),
            counters: [
                { id: 'row', label: 'Row', max: 5 },
                { id: 'hidden', label: 'Hidden', max: 5 },
            ],
            counterRow: [{ kind: 'count', counter: 'row' }],
        };
        expect(progressCountProblems(cat)).toEqual([expect.stringContaining('"row"')]);
    });
});

describe('checkCatalogue on opens (ITEMS-41)', () => {
    it('refuses opens naming no set, and opens on an amount', () => {
        const problems = checkCatalogue(
            catalogue(
                [
                    { id: 'a', label: 'A', opens: { checklist: 'nope' } },
                    { id: 'b', label: 'B', amount: true, opens: { checklist: 'rooms' } },
                ],
                [set('rooms')],
            ),
        );
        expect(problems).toEqual([
            'counter a.opens: unknown checklist "nope"',
            "counter b: an amount opens nothing, so it can't name opens",
        ]);
    });

    it("checks a row's when like its other conditions (ITEMS-43)", () => {
        const cat = catalogue(
            [{ id: 'x', label: 'X' }],
            [{ ...set('rooms'), entries: [{ id: 'a', name: 'A', when: { has: 'nope' } }] }],
        );
        expect(checkCatalogue(cat)).toEqual(['collectibles rooms/a.when: unknown item "nope"']);
    });
});

describe('checkCatalogue on a row that opens a list (ITEMS-85)', () => {
    const rowOpening = (checklist: string): CollectibleSet => ({
        ...set('hearts'),
        entries: [{ id: 'thirteen', name: 'Thirteen from Pieces', opens: { checklist } }],
    });

    it.each([
        ['a set that exists', 'pieces', []],
        ['no set', 'nope', ['collectibles hearts/thirteen.opens: unknown checklist "nope"']],
    ] as const)('a row opening %s', (_, target, expected) => {
        const cat = catalogue([{ id: 'x', label: 'X' }], [rowOpening(target), set('pieces')]);
        expect(checkCatalogue(cat)).toEqual(expected);
    });
});
