import { describe, expect, it } from 'vitest';
import type { Condition, ConditionResult } from '../condition.js';
import { evaluate } from '../condition.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types.js';
import type { Catalogue } from './catalogue.js';
import { CatalogueSchema, checkCatalogue } from './catalogue.js';

const base: Catalogue = {
    items: [{ id: 'key', label: 'Key' }],
    counters: [{ id: 'clears', label: 'Clears', max: 10 }],
    flagSets: [],
    inventoryLayouts: [],
    missions: [{ id: 'm1', title: 'First', group: 'main', done: { ref: 'reached' } }],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

const withConditions = (conditions: Record<string, Condition>): Catalogue => ({
    ...base,
    conditions,
});

const state = (counters?: Record<string, number>): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: ['key'],
    objectives: {},
    flags: {},
    ...(counters ? { counters } : {}),
});

describe('named conditions', () => {
    it('NAMEDCOND-01: the table and a { ref } parse, in a mission and in another entry', () => {
        const cat = withConditions({
            reached: { all: [{ ref: 'base' }, { counter: 'clears', gte: 2 }] },
            base: { has: 'key' },
        });
        expect(CatalogueSchema.safeParse(cat).success).toBe(true);
        expect(checkCatalogue(cat)).toEqual([]);
    });

    it.each<[string, Record<string, number> | undefined, ConditionResult]>([
        ['met', { clears: 3 }, 'met'],
        ['unmet', { clears: 1 }, 'unmet'],
        ['unknown', undefined, 'unknown'],
    ])('NAMEDCOND-02: a ref is as %s as what it names', (_label, counters, expected) => {
        const cat = withConditions({ reached: { counter: 'clears', gte: 2 } });
        const s = state(counters);
        expect(evaluate({ ref: 'reached' }, s, createEvaluationContext(cat, s))).toBe(expected);
        expect(evaluate({ not: { ref: 'reached' } }, s, createEvaluationContext(cat, s))).toBe(
            expected === 'met' ? 'unmet' : expected === 'unmet' ? 'met' : 'unknown',
        );
    });

    it('NAMEDCOND-03: a name read by many refs is evaluated once per context', () => {
        let reads = 0;
        const counted: Record<string, number> = {};
        Object.defineProperty(counted, 'clears', {
            enumerable: true,
            get: () => {
                reads += 1;
                return 3;
            },
        });
        const cat = withConditions({ reached: { counter: 'clears', gte: 2 } });
        const s = state(counted);
        const ctx = createEvaluationContext(cat, s);
        evaluate({ all: [{ ref: 'reached' }, { ref: 'reached' }, { ref: 'reached' }] }, s, ctx);
        expect(reads).toBe(1);
        /* a new state gets a new context, so its answer is read afresh */
        evaluate({ ref: 'reached' }, s, createEvaluationContext(cat, s));
        expect(reads).toBe(2);
    });

    it('NAMEDCOND-04: the check names a ref that names nothing', () => {
        const cat: Catalogue = {
            ...withConditions({ a: { ref: 'ghost' } }),
            missions: [{ id: 'm1', title: 'First', group: 'main', done: { ref: 'nope' } }],
        };
        expect(checkCatalogue(cat)).toEqual([
            'mission m1.done: unknown condition "nope"',
            'condition a: unknown condition "ghost"',
        ]);
        /* a name that is on Object.prototype is not in the table */
        const proto: Catalogue = {
            ...base,
            missions: [{ ...base.missions[0]!, done: { ref: 'toString' } }],
        };
        expect(checkCatalogue(proto)).toEqual(['mission m1.done: unknown condition "toString"']);
    });

    it('NAMEDCOND-05: the check names a cycle and the names on it', () => {
        const cat = withConditions({
            reached: { ref: 'b' },
            b: { any: [{ has: 'key' }, { ref: 'c' }] },
            c: { not: { ref: 'b' } },
            self: { ref: 'self' },
        });
        expect(checkCatalogue(cat)).toEqual([
            'condition cycle: b -> c -> b',
            'condition cycle: self -> self',
        ]);
        expect(
            checkCatalogue(withConditions({ reached: { ref: 'b' }, b: { has: 'key' } })),
        ).toEqual([]);
    });

    it('NAMEDCOND-06: a ref with no table, or a cycle, throws', () => {
        expect(() => evaluate({ ref: 'reached' }, state())).toThrow(/names no pack condition/);
        const cyc = withConditions({ reached: { ref: 'b' }, b: { ref: 'reached' } });
        const s = state();
        expect(() => evaluate({ ref: 'reached' }, s, createEvaluationContext(cyc, s))).toThrow(
            /refers to itself/,
        );
    });

    it('NAMEDCOND-07: what a named condition reads is checked', () => {
        const cat: Catalogue = {
            ...withConditions({
                reached: { all: [{ has: 'nokey' }, { counter: 'nope', gte: 1 }] },
            }),
        };
        expect(checkCatalogue(cat)).toEqual([
            'condition reached: unknown item "nokey"',
            'condition reached: unknown counter "nope"',
        ]);
    });
});
