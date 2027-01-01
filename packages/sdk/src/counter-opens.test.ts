import { describe, expect, it } from 'vitest';
import type { Catalogue, CatalogueCounter, CollectibleSet } from './catalogue/catalogue-schema.js';
import { checkCatalogue } from './catalogue/catalogue-schema.js';
import {
    findCounterChecklist,
    listReachLine,
    progressCountProblems,
    reachableListIds,
    unreachableListProblems,
} from './counter-opens.js';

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

describe('a list nobody can open (ITEMS-103)', () => {
    const rowOpening = (id: string, checklist: string): CollectibleSet => ({
        ...set(id),
        entries: [{ id: 'r', name: 'R', opens: { checklist } }],
    });
    const drawn = (counters: CatalogueCounter[], sets: CollectibleSet[]): Catalogue =>
        catalogue(counters, sets);

    it('ITEMS-103: names a list no counter Inventory draws opens', () => {
        const cat = drawn([{ id: 'c', label: 'C' }], [set('shards'), set('rooms', 'c')]);
        expect(unreachableListProblems(cat)).toEqual([expect.stringContaining('"shards"')]);
        expect([...reachableListIds(cat)]).toEqual(['rooms']);
    });

    it('ITEMS-103: a list reached by a counter drawn in the counter row is not named', () => {
        const cat: Catalogue = {
            ...catalogue([{ id: 'c', label: 'C' }], [set('keys', 'c')]),
            inventoryLayouts: [],
            counterRow: [{ kind: 'count', counter: 'c' }],
        };
        expect(unreachableListProblems(cat)).toEqual([]);
    });

    it('ITEMS-103: a counter Inventory does not draw opens nothing', () => {
        const cat: Catalogue = {
            ...catalogue([{ id: 'c', label: 'C' }], [set('keys', 'c')]),
            inventoryLayouts: [],
        };
        expect(unreachableListProblems(cat)).toEqual([expect.stringContaining('"keys"')]);
    });

    it('ITEMS-103: a list reached by a counter that names it with opens is not named', () => {
        const cat = drawn(
            [{ id: 'c', label: 'C', opens: { checklist: 'badges' } }],
            [set('badges')],
        );
        expect(unreachableListProblems(cat)).toEqual([]);
    });

    it('ITEMS-103: a list reached by a row of a reached list, as far as it goes', () => {
        const cat = drawn(
            [{ id: 'c', label: 'C', opens: { checklist: 'a' } }],
            [rowOpening('a', 'b'), rowOpening('b', 'c2'), set('c2'), set('lonely')],
        );
        expect([...reachableListIds(cat)].sort()).toEqual(['a', 'b', 'c2']);
        expect(unreachableListProblems(cat)).toEqual([expect.stringContaining('"lonely"')]);
    });

    it('ITEMS-103: a row of a list nobody can open opens nothing, so both lists are named', () => {
        const cat = drawn([{ id: 'c', label: 'C' }], [rowOpening('x', 'y'), set('y')]);
        expect(unreachableListProblems(cat)).toHaveLength(2);
    });

    it('ITEMS-103: rows that open each other in a loop end', () => {
        const cat = drawn(
            [{ id: 'c', label: 'C', opens: { checklist: 'a' } }],
            [rowOpening('a', 'b'), rowOpening('b', 'a')],
        );
        expect(unreachableListProblems(cat)).toEqual([]);
    });

    it('ITEMS-103: says how many lists it looked at, and that a game has none', () => {
        const cat = drawn(
            [{ id: 'c', label: 'C', opens: { checklist: 'a' } }],
            [set('a'), set('b')],
        );
        expect(listReachLine(cat)).toBe('2 lists, 1 can be opened');
        expect(listReachLine(drawn([], []))).toBe('no lists');
        expect(listReachLine(drawn([], [set('a')]))).toBe('1 list, 0 can be opened');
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
