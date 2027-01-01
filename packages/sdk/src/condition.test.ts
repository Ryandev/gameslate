import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Condition, ConditionResult } from './condition.js';
import { collectReferences, evaluate } from './condition.js';
import { ConditionSchema } from './condition-schema.js';
import { GameStateSchema, type GameState } from './types-schema.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'kokiri_forest',
    position: null,
    difficulty: 'day_1',
    variant: 'vanilla',
    inventory: ['song_lullaby', 'kokiri_sword'],
    inventoryUnread: ['din_fire'],
    objectives: {},
    flags: { is_adult: false },
    counters: { heartContainers: 5 },
    flagSets: { gs: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0b0000_0010] },
};

const cases: Array<[string, Condition, ConditionResult]> = [
    ['has: owned item', { has: 'song_lullaby' }, 'met'],
    ['has: missing item', { has: 'song_time' }, 'unmet'],
    ['has: an item the decoder does not read is unknown', { has: 'din_fire' }, 'unknown'],
    ['not: an unread item stays unknown', { not: { has: 'din_fire' } }, 'unknown'],
    [
        'any: a held item decides past an unread one',
        { any: [{ has: 'din_fire' }, { has: 'kokiri_sword' }] },
        'met',
    ],
    ['flag: false', { flag: 'is_adult' }, 'unmet'],
    ['flag: not streamed is unknown, not false', { flag: 'deku_tree_clear' }, 'unknown'],
    ['bit: set', { bit: { set: 'gs', index: 12, mask: 0x02 } }, 'met'],
    ['bit: clear', { bit: { set: 'gs', index: 12, mask: 0x04 } }, 'unmet'],
    [
        'bit: byte beyond streamed data is unknown',
        { bit: { set: 'gs', index: 20, mask: 1 } },
        'unknown',
    ],
    [
        'bit: flag set not streamed is unknown',
        { bit: { set: 'chest:85', index: 0, mask: 1 } },
        'unknown',
    ],
    ['byte: equal', { byte: { set: 'gs', index: 12, eq: 0x02 } }, 'met'],
    ['byte: other value', { byte: { set: 'gs', index: 12, eq: 0x03 } }, 'unmet'],
    ['byte: equality, not a bit subset', { byte: { set: 'gs', index: 12, eq: 0 } }, 'unmet'],
    ['byte: zero equals a clear byte', { byte: { set: 'gs', index: 0, eq: 0 } }, 'met'],
    [
        'byte: byte beyond streamed data is unknown',
        { byte: { set: 'gs', index: 20, eq: 0 } },
        'unknown',
    ],
    [
        'byte: flag set not streamed is unknown',
        { byte: { set: 'chest:85', index: 0, eq: 0 } },
        'unknown',
    ],
    ['counter: gte met', { counter: 'heartContainers', gte: 5 }, 'met'],
    ['counter: gte unmet', { counter: 'heartContainers', gte: 6 }, 'unmet'],
    ['counter: lte unmet', { counter: 'heartContainers', lte: 4 }, 'unmet'],
    ['counter: missing is unknown', { counter: 'magic', gte: 1 }, 'unknown'],
    ['at: here', { at: 'kokiri_forest' }, 'met'],
    ['at: elsewhere', { at: 'hyrule_field' }, 'unmet'],
    ['difficulty: current', { difficulty: 'day_1' }, 'met'],
    ['difficulty: other', { difficulty: 'night_3' }, 'unmet'],
    ['variant: current', { variant: 'vanilla' }, 'met'],
    ['variant: other', { variant: 'randomizer' }, 'unmet'],
    ['mission: no resolver is unknown', { mission: 'deku_tree' }, 'unknown'],
    ['not: flips met', { not: { has: 'kokiri_sword' } }, 'unmet'],
    ['not: keeps unknown', { not: { flag: 'nope' } }, 'unknown'],
    [
        'all: one unmet decides',
        { all: [{ has: 'kokiri_sword' }, { has: 'nope' }, { flag: 'x' }] },
        'unmet',
    ],
    ['all: unknown without unmet', { all: [{ has: 'kokiri_sword' }, { flag: 'x' }] }, 'unknown'],
    ['all: every part met', { all: [{ has: 'kokiri_sword' }, { at: 'kokiri_forest' }] }, 'met'],
    ['any: one met decides', { any: [{ flag: 'x' }, { has: 'kokiri_sword' }] }, 'met'],
    ['any: unknown without met', { any: [{ flag: 'x' }, { has: 'nope' }] }, 'unknown'],
    ['any: every part unmet', { any: [{ has: 'nope' }, { at: 'elsewhere' }] }, 'unmet'],
];

describe('evaluate', () => {
    it.each(cases)('%s', (_name, cond, expected) => {
        expect(evaluate(cond, state)).toBe(expected);
    });

    it('resolves missions through the context', () => {
        const ctx = {
            missionStatus: (id: string): ConditionResult => (id === 'done' ? 'met' : 'unmet'),
        };
        expect(evaluate({ mission: 'done' }, state, ctx)).toBe('met');
        expect(evaluate({ mission: 'other' }, state, ctx)).toBe('unmet');
    });

    it("doesn't read a contract-3 `stats` value as a counter (contract 4)", () => {
        const old = GameStateSchema.parse({ ...state, stats: { skulltulas: 7 } });
        expect(evaluate({ counter: 'skulltulas', gte: 7 }, old)).toBe('unknown');
    });

    it('treats an unread inventory as unknown, not "not held"', () => {
        const { inventory: _read, ...unread } = state;
        expect(evaluate({ has: 'song_lullaby' }, unread)).toBe('unknown');
        expect(evaluate({ not: { has: 'song_time' } }, unread)).toBe('unknown');
    });

    it('treats an unstreamed difficulty or variant as unknown, not unmet', () => {
        const bare = { ...state, difficulty: undefined, variant: undefined };
        expect(evaluate({ difficulty: 'day_1' }, bare)).toBe('unknown');
        expect(evaluate({ not: { variant: 'randomizer' } }, bare)).toBe('unknown');
    });
});

describe('ConditionSchema', () => {
    it('accepts a byte condition', () => {
        const cond = { byte: { set: 'objects', index: 3, eq: 0 } };
        expect(ConditionSchema.parse(cond)).toEqual(cond);
    });

    it('accepts nested conditions', () => {
        const cond = { all: [{ has: 'a' }, { not: { bit: { set: 'gs', index: 1, mask: 4 } } }] };
        expect(ConditionSchema.parse(cond)).toEqual(cond);
    });

    it.each([
        ['unknown key', { owns: 'a' }],
        ['two kinds at once', { has: 'a', flag: 'b' }],
        ['mask out of byte range', { bit: { set: 'gs', index: 0, mask: 256 } }],
        ['byte value out of range', { byte: { set: 'gs', index: 0, eq: 256 } }],
        ['negative byte value', { byte: { set: 'gs', index: 0, eq: -1 } }],
        ['byte with a mask', { byte: { set: 'gs', index: 0, eq: 1, mask: 1 } }],
        ['empty all', { all: [] }],
    ])('rejects %s', (_name, bad) => {
        expect(ConditionSchema.safeParse(bad).success).toBe(false);
    });
});

describe('collectReferences', () => {
    it('finds every referenced id through nesting', () => {
        const refs = collectReferences({
            all: [
                { has: 'song_time' },
                { any: [{ mission: 'forest' }, { counter: 'hearts', gte: 3 }] },
                { not: { bit: { set: 'gs', index: 0, mask: 1 } } },
                { not: { variant: 'randomizer' } },
                { byte: { set: 'objects', index: 3, eq: 17 } },
                { any: [{ flag: 'is_adult' }] },
            ],
        });
        expect(refs).toEqual({
            items: ['song_time'],
            missions: ['forest'],
            counters: ['hearts'],
            flagSets: ['gs', 'objects'],
            variants: ['randomizer'],
            flags: ['is_adult'],
        });
    });
});

describe('ConditionSchema', () => {
    /* z.lazy calls its getter on every parse: a schema built inside it is rebuilt per condition,
     * which held the daemon's loop 1.4 s on a large map manifest (2026-12-19) */
    it('builds its union once, however many conditions it parses', () => {
        expect(ConditionSchema).toBeInstanceOf(z.ZodLazy);
        if (!(ConditionSchema instanceof z.ZodLazy)) return;
        const first: unknown = ConditionSchema.schema;
        ConditionSchema.parse({ all: [{ has: 'a' }, { not: { flag: 'b' } }] });
        expect(ConditionSchema.schema).toBe(first);
    });
});
