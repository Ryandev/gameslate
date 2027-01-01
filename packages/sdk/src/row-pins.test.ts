import { describe, expect, it } from 'vitest';
import { catalogueFlagRefs } from './catalogue/catalogue.js';
import { CatalogueSchema, checkCatalogue } from './catalogue/catalogue-schema.js';
import { catalogueRowPins, findEntryPin } from './guide-pins.js';
import { findRowPin, rowPinProblems } from './row-pins.js';
import { RowPinsSchema, type RowPin } from './row-pins-schema.js';
import type { GameState } from './types-schema.js';
import { TimelineEntrySchema } from './views.js';

const state = (flags: Record<string, boolean>): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'inn',
    position: null,
    objectives: {},
    flags,
});

const TRADE: RowPin[] = [
    { when: { flag: 'has_letter' }, pinId: 'guard', locationId: 'gate' },
    { when: { flag: 'has_egg' }, pinId: 'cook', locationId: 'inn' },
    { pinId: 'farmer', locationId: 'farm' },
];

describe('MISSIONS-55: the first pin whose condition holds', () => {
    it.each<[string, Record<string, boolean>, string]>([
        ['the first of two that hold', { has_letter: true, has_egg: true }, 'guard'],
        ['the second when only it holds', { has_letter: false, has_egg: true }, 'cook'],
        [
            'the one with no condition when none holds',
            { has_letter: false, has_egg: false },
            'farmer',
        ],
        ['a later one that is met, past one that reads unknown', { has_egg: true }, 'cook'],
    ])('%s', (_, flags, pinId) => {
        expect(findRowPin(TRADE, state(flags), {})?.pinId).toBe(pinId);
    });

    it.each<[string, Partial<GameState>]>([
        ['the inventory is not read', {}],
        ['only the letter is unread', { inventory: [], inventoryUnread: ['letter'] }],
    ])('is none, not the one with no condition, when %s', (_, read) => {
        const pins: RowPin[] = [
            { when: { has: 'letter' }, pinId: 'guard', locationId: 'gate' },
            { when: { has: 'egg' }, pinId: 'cook', locationId: 'inn' },
            { pinId: 'farmer', locationId: 'farm' },
        ];
        expect(findRowPin(pins, { ...state({}), ...read }, {})).toBeNull();
        /* a met one after it still wins, and all read as not held gives the last */
        const egg = { ...state({}), inventory: ['egg'], inventoryUnread: ['letter'] };
        expect(findRowPin(pins, egg, {})?.pinId).toBe('cook');
        expect(findRowPin(pins, { ...state({}), inventory: [] }, {})?.pinId).toBe('farmer');
    });

    it('is none when no condition is met, unmet or unknown, and for a row with no pins', () => {
        const some = TRADE.slice(0, 2);
        expect(findRowPin(some, state({ has_letter: false, has_egg: false }), {})).toBeNull();
        expect(findRowPin(some, state({}), {})).toBeNull();
        expect(findRowPin(undefined, state({}), {})).toBeNull();
    });

    it('names a pin by both ids, and an empty list is refused', () => {
        expect(RowPinsSchema.safeParse(TRADE).success).toBe(true);
        expect(RowPinsSchema.safeParse([{ pinId: 'guard' }]).success).toBe(false);
        expect(RowPinsSchema.safeParse([]).success).toBe(false);
    });
});

const catalogue = (over: { pins?: unknown; entry?: Record<string, unknown> } = {}) => ({
    items: [{ id: 'hook', label: 'Hook' }],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
    missions: [
        {
            id: 'trade',
            title: 'Trade',
            group: 'side',
            done: { flag: 'traded' },
            ...('pins' in over ? { pins: over.pins } : {}),
        },
    ],
    itemGuide: [{ id: 'hook', title: 'Hook', item: 'hook', ...over.entry }],
});

describe('MISSIONS-57: what the pack check says of row pins', () => {
    it('passes a good list, and a pack without one is as it was', () => {
        expect(checkCatalogue(catalogue({ pins: TRADE, entry: { pins: TRADE } }))).toEqual([]);
        expect(checkCatalogue(catalogue())).toEqual([]);
        expect(JSON.stringify(CatalogueSchema.parse(catalogue()))).not.toContain('pins');
        expect(catalogueRowPins(CatalogueSchema.parse(catalogue()))).toEqual([]);
    });

    it('refuses a pin after one that always holds, on a mission and an entry', () => {
        const pins = [TRADE[2], TRADE[0]];
        const problems = checkCatalogue(catalogue({ pins, entry: { pins } }));
        expect(problems).toHaveLength(2);
        expect(problems.join()).toMatch(/mission trade: pins\[0\] has no when/);
        expect(problems.join()).toMatch(/reference itemGuide\/hook: pins\[0\] has no when/);
    });

    it('refuses a condition on an item the pack has not declared, naming where', () => {
        const pins = [{ when: { has: 'nope' }, pinId: 'a', locationId: 'b' }];
        const problems = checkCatalogue(catalogue({ pins, entry: { pins } }));
        expect(problems).toHaveLength(2);
        expect(problems.join()).toMatch(/mission trade\.pins\[0\]\.when.*nope/);
        expect(problems.join()).toMatch(/reference itemGuide\/hook\.pins\[0\]\.when.*nope/);
    });

    it('keeps the flags its conditions read', () => {
        const flags = catalogueFlagRefs(CatalogueSchema.parse(catalogue({ pins: TRADE })));
        expect([...flags]).toEqual(expect.arrayContaining(['has_letter', 'has_egg']));
    });

    it('names a place and a pin the maps lack', () => {
        const rows = catalogueRowPins(
            CatalogueSchema.parse(catalogue({ pins: TRADE, entry: { pins: TRADE.slice(1) } })),
        );
        const places = [
            { locationId: 'gate', pinIds: ['guard'] },
            { locationId: 'inn', pinIds: ['door'] },
            { locationId: 'inn', pinIds: ['cook'] },
        ];
        expect(
            rowPinProblems(rows, [...places, { locationId: 'farm', pinIds: ['farmer'] }]),
        ).toEqual([]);
        expect(rowPinProblems(rows, [...places, { locationId: 'farm', pinIds: ['cow'] }])).toEqual([
            'mission trade: "farm" has no pin "farmer"',
            'reference itemGuide/hook: "farm" has no pin "farmer"',
        ]);
        expect(rowPinProblems(rows, places)).toEqual([
            'mission trade: no place "farm"',
            'reference itemGuide/hook: no place "farm"',
        ]);
    });
});

describe('ITEMS-91: the pin an item guide entry opens', () => {
    it('is its list, first that holds, else its own pin', () => {
        const s = state({ has_letter: false, has_egg: true });
        expect(findEntryPin({ pins: TRADE }, s, {})?.pinId).toBe('cook');
        expect(findEntryPin({ pins: TRADE.slice(0, 1) }, s, {})).toBeNull();
        expect(findEntryPin({ pins: TRADE }, null, {})).toBeNull();
        expect(findEntryPin({ pinId: 'a', locationId: 'b' }, null, {})).toEqual({
            pinId: 'a',
            locationId: 'b',
        });
        expect(findEntryPin({}, s, {})).toBeNull();
    });

    it.each([{ pinId: 'a' }, { locationId: 'b' }])('refuses pins beside %o', extra => {
        const problems = checkCatalogue(catalogue({ entry: { pins: TRADE, ...extra } }));
        expect(problems).toEqual([expect.stringMatching(/itemGuide\/hook: gives both pins and/)]);
    });
});

describe('MISSIONS-56: a timeline entry with pins', () => {
    const entry = (pins?: unknown) => ({
        id: 'e',
        title: 'Anju',
        when: 'Now',
        status: 'now',
        ...(pins === undefined ? {} : { pins }),
    });
    const ok = (pins: unknown) => TimelineEntrySchema.safeParse(entry(pins)).success;

    it('takes the same list, and one without it is as it was', () => {
        expect(TimelineEntrySchema.parse(entry(TRADE)).pins).toEqual(TRADE);
        expect(TimelineEntrySchema.parse(entry())).toEqual(entry());
    });

    it('MISSIONS-57: refuses a pin after one with no condition, naming the entry', () => {
        const parsed = TimelineEntrySchema.safeParse(entry([TRADE[2], TRADE[0]]));
        expect(parsed.error?.issues.map(i => i.message)).toEqual([
            expect.stringMatching(/timeline entry e: pins\[0\] has no when/),
        ]);
    });

    it('bounds what a plugin may send: ids, a condition, the list', () => {
        expect(ok([{ pinId: 'x'.repeat(201), locationId: 'b' }])).toBe(false);
        expect(ok([{ when: { flag: 'x'.repeat(1001) }, pinId: 'a', locationId: 'b' }])).toBe(false);
        expect(ok(Array.from({ length: 41 }, () => TRADE[2]))).toBe(false);
        expect(ok([{ when: { ref: 'named' }, pinId: 'a', locationId: 'b' }])).toBe(false);
    });
});
