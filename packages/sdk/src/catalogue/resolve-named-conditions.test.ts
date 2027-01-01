import { describe, expect, it } from 'vitest';
import type { Condition, ConditionResult } from '../condition.js';
import { collectReferences, evaluate } from '../condition.js';
import { ConditionSchema } from '../condition-schema.js';
import { unpairedUnprovenGates } from '../ref-gates.js';
import {
    MAX_NAMED_DEPTH,
    MAX_NAMED_SIZE,
    resolveNamedConditions,
    resolveNamedConditionsOf,
} from './resolve-named-conditions.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types-schema.js';
import type { Catalogue } from './catalogue-schema.js';
import { CatalogueSchema, checkCatalogue } from './catalogue-schema.js';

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

const missionDone = (cat: Catalogue): Condition => cat.missions[0]!.done;

/** a chain of `n` names, each naming the next, the last a plain condition */
const chain = (n: number): Catalogue =>
    withConditions(
        Object.fromEntries(
            Array.from({ length: n }, (_, i): [string, Condition] => [
                i === 0 ? 'reached' : `n${i}`,
                i === n - 1 ? { has: 'key' } : { ref: `n${i + 1}` },
            ]),
        ),
    );

/** what resolving refuses, or nothing */
const refusals = (cat: Catalogue): string[] => {
    const result = resolveNamedConditionsOf(cat);
    return result.ok ? [] : result.problems;
};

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
    ])(
        'NAMEDCOND-02: a resolved ref is as %s as what it names, with no table',
        (_l, counters, expected) => {
            const cat = resolveNamedConditions(
                withConditions({ reached: { counter: 'clears', gte: 2 } }),
            );
            const s = state(counters);
            expect(evaluate(missionDone(cat), s)).toBe(expected);
            const negated = resolveNamedConditions({
                ...withConditions({ reached: { counter: 'clears', gte: 2 } }),
                missions: [
                    { id: 'm1', title: 'F', group: 'main', done: { not: { ref: 'reached' } } },
                ],
            });
            expect(evaluate(missionDone(negated), s)).toBe(
                expected === 'met' ? 'unmet' : expected === 'unmet' ? 'met' : 'unknown',
            );
        },
    );

    it('NAMEDCOND-02: what reads a condition sees through a name, and the input is kept', () => {
        const input = withConditions({
            reached: { ref: 'inner' },
            inner: { all: [{ has: 'key' }, { flag: 'maybe' }] },
        });
        const cat = resolveNamedConditions(input);
        expect(collectReferences(missionDone(cat)).items).toEqual(['key']);
        expect(missionDone(input)).toEqual({ ref: 'reached' });
        const gated = (conditions: Record<string, Condition>): Catalogue =>
            resolveNamedConditions({
                ...withConditions(conditions),
                reference: [
                    {
                        id: 's',
                        title: 'S',
                        entries: [{ id: 'e', title: 'E', revealWhen: { ref: 'reached' } }],
                    },
                ],
            });
        /* the flag is paired with a proven item inside the name, so nothing is unpaired */
        expect(unpairedUnprovenGates(gated(input.conditions ?? {}), ['maybe'])).toEqual([]);
        /* an unproven flag alone behind a name is still caught (SPOILERS-34) */
        expect(
            unpairedUnprovenGates(gated({ reached: { flag: 'maybe' } }), ['maybe']),
        ).toHaveLength(1);
    });

    it('NAMEDCOND-03: a name used in many places is one object, read once per state', () => {
        const cat = resolveNamedConditions({
            ...withConditions({ reached: { counter: 'clears', gte: 2 }, wide: { ref: 'reached' } }),
            missions: [
                { id: 'm1', title: 'A', group: 'main', done: { ref: 'wide' } },
                {
                    id: 'm2',
                    title: 'B',
                    group: 'main',
                    done: { all: [{ ref: 'reached' }, { has: 'key' }] },
                },
            ],
        });
        const a = cat.missions[0]!.done;
        const b = cat.missions[1]!.done;
        expect(a).toBe(cat.conditions?.['reached']);
        expect(cat.conditions?.['wide']).toBe(a);
        expect('all' in b && b.all[0]).toBe(a);
        /* the shared object is read once through a state's context */
        let reads = 0;
        const counted: Record<string, number> = {};
        Object.defineProperty(counted, 'clears', {
            enumerable: true,
            get: () => {
                reads += 1;
                return 3;
            },
        });
        const shared: Condition = { any: [{ counter: 'clears', gte: 2 }] };
        const s = state(counted);
        const ctx = createEvaluationContext(cat, s);
        evaluate({ all: [shared, shared, shared] }, s, ctx);
        expect(reads).toBe(1);
        /* a new state gets a new context, so its answer is read afresh */
        evaluate(shared, s, createEvaluationContext(cat, s));
        expect(reads).toBe(2);
    });

    it('NAMEDCOND-04: a ref that names nothing is refused, by the check and by resolving', () => {
        const cat: Catalogue = {
            ...withConditions({ a: { ref: 'ghost' } }),
            missions: [{ id: 'm1', title: 'First', group: 'main', done: { ref: 'nope' } }],
        };
        expect(checkCatalogue(cat)).toEqual([
            'missions.0.done: unknown condition "nope"',
            'condition a: unknown condition "ghost"',
        ]);
        expect(() => resolveNamedConditions(cat)).toThrow(/unknown condition "nope"/);
        /* a name that is on Object.prototype is not in the table */
        for (const name of ['toString', 'constructor', '__proto__']) {
            const proto: Catalogue = {
                ...base,
                missions: [{ ...base.missions[0]!, done: { ref: name } }],
            };
            expect(checkCatalogue(proto)).toEqual([`missions.0.done: unknown condition "${name}"`]);
            expect(() => resolveNamedConditions(proto)).toThrow(/unknown condition/);
        }
    });

    it('NAMEDCOND-05: a cycle is refused, naming the names on it', () => {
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
        expect(() => resolveNamedConditions(cat)).toThrow(/condition cycle: b -> c -> b/);
        expect(
            checkCatalogue(withConditions({ reached: { ref: 'b' }, b: { has: 'key' } })),
        ).toEqual([]);
    });

    it('NAMEDCOND-06: a chain deeper than the limit is refused, one at the limit is not', () => {
        expect(MAX_NAMED_DEPTH).toBe(16);
        expect(checkCatalogue(chain(MAX_NAMED_DEPTH))).toEqual([]);
        expect(() => resolveNamedConditions(chain(MAX_NAMED_DEPTH))).not.toThrow();
        const problems = checkCatalogue(chain(MAX_NAMED_DEPTH + 1));
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^condition chain deeper than 16: reached -> n1 -> /);
        expect(() => resolveNamedConditions(chain(MAX_NAMED_DEPTH + 1))).toThrow(/deeper than 16/);
    });

    const route = (from: number, to: number): string =>
        Array.from({ length: to - from + 1 }, (_, i) =>
            from + i === 0 ? 'reached' : `n${from + i}`,
        ).join(' -> ');
    const usingNames = (conditions: Record<string, Condition>, order: string[]): Catalogue => ({
        ...base,
        conditions,
        missions: order.map((n, i) => ({
            id: `m${i}`,
            title: 'M',
            group: 'main',
            done: { ref: n },
        })),
    });

    it('NAMEDCOND-06: the depth cap holds whatever order the names are used in', () => {
        const names = chain(40).conditions!;
        // the first chain too deep, reported once, the same whichever name is used first
        expect(refusals(usingNames(names, ['reached']))).toEqual([
            `condition chain deeper than 16: ${route(0, 16)}`,
        ]);
        expect(refusals(usingNames(names, ['n30', 'n20', 'n10', 'reached']))).toEqual([
            `condition chain deeper than 16: ${route(23, 39)}`,
        ]);
    });

    it('NAMEDCOND-06: the boundary is 16 and 17 names, in a shuffled order', () => {
        const order = ['n9', 'n3', 'n12', 'reached', 'n6', 'n15'];
        expect(refusals(usingNames(chain(16).conditions!, order))).toEqual([]);
        expect(refusals(usingNames(chain(17).conditions!, order))).toHaveLength(1);
    });

    it('NAMEDCOND-06: a chain of 5,000 names is refused with a plain problem, not a stack overflow', () => {
        expect(refusals(chain(5000))).toEqual([`condition chain deeper than 16: ${route(0, 16)}`]);
        expect(() => resolveNamedConditions(chain(5000))).toThrow(/deeper than 16/);
    });

    it('NAMEDCOND-06: a chain of 30,000 names used from its tail is refused, quickly, in little memory', () => {
        const names = chain(30_000).conditions!;
        const tailFirst = Array.from({ length: 30_000 }, (_, i) =>
            i === 29_999 ? 'reached' : `n${29_999 - i}`,
        );
        const started = Date.now();
        const problems = refusals(usingNames(names, tailFirst));
        expect(Date.now() - started).toBeLessThan(5000);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^condition chain deeper than 16: n\d+ -> /);
        expect(refusals(chain(2000))).toEqual([`condition chain deeper than 16: ${route(0, 16)}`]);
    });

    const wide = (n: number): Catalogue =>
        withConditions(
            Object.fromEntries(
                Array.from({ length: n }, (_, i): [string, Condition] => [
                    i === 0 ? 'reached' : `n${i}`,
                    i === n - 1
                        ? { has: 'key' }
                        : { all: Array.from({ length: 4 }, () => ({ ref: `n${i + 1}` })) },
                ]),
            ),
        );

    it('NAMEDCOND-06: a table whose names each use the next four times is refused, fast', () => {
        const started = Date.now();
        const problems = refusals(wide(14));
        expect(Date.now() - started).toBeLessThan(2000);
        expect(problems).toEqual([
            'condition n3 is too big: written out it is more than 1000000 nodes',
            "the catalogue's uses of conditions write out to more than 1000000 nodes",
        ]);
        expect(() => resolveNamedConditions(wide(14))).toThrow(/too big/);
        expect(checkCatalogue(wide(14)).join('\n')).toMatch(/too big/);
        // and a table of the same shape, well under the cap, is accepted
        expect(refusals(wide(6))).toEqual([]);
    });

    it('NAMEDCOND-06: a catalogue whose uses together pass the cap is refused', () => {
        // the name is under the cap; 4,000 missions each using its ~300 nodes pass it together
        const body: Condition = { all: Array.from({ length: 300 }, () => ({ has: 'key' })) };
        const cat: Catalogue = {
            ...withConditions({ reached: body }),
            missions: Array.from({ length: 4000 }, (_, i) => ({
                id: `m${i}`,
                title: 'M',
                group: 'main',
                done: { ref: 'reached' },
            })),
        };
        expect(refusals(cat)).toEqual([
            "the catalogue's uses of conditions write out to more than 1000000 nodes",
        ]);
    });

    it('NAMEDCOND-06: a pack as big as the biggest known (98 KB written out) is accepted', () => {
        // Star Fox 64 shape: 150 gates each repeating one chain of 40 clears, written as a name
        const clears: Condition = {
            all: Array.from({ length: 40 }, (_, i) => ({ counter: 'clears', gte: i })),
        };
        const cat: Catalogue = {
            ...withConditions({ reached: clears }),
            missions: Array.from({ length: 150 }, (_, i) => ({
                id: `m${i}`,
                title: 'M',
                group: 'main',
                done: { ref: 'reached' },
            })),
        };
        expect(refusals(cat)).toEqual([]);
        const resolved = resolveNamedConditions(cat);
        expect(JSON.stringify(resolved.missions.map(m => m.done)).length).toBeGreaterThan(98_000);
        const nodes = (v: unknown): number =>
            typeof v === 'object' && v !== null
                ? 1 + Object.values(v).reduce((n: number, c: unknown) => n + nodes(c), 0)
                : 1;
        expect(nodes(resolved.missions.map(m => m.done))).toBeLessThan(MAX_NAMED_SIZE);
    });

    it('NAMEDCOND-07: what a named condition reads is checked, once where it is written', () => {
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

    it('NAMEDCOND-08: a map, navigation or actor-notes condition may not be a { ref }', () => {
        expect(ConditionSchema.safeParse({ ref: 'reached' }).success).toBe(false);
        expect(ConditionSchema.safeParse({ all: [{ not: { ref: 'reached' } }] }).success).toBe(
            false,
        );
        expect(ConditionSchema.safeParse({ has: 'key' }).success).toBe(true);
    });
});
