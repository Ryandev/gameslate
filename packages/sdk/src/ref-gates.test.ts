import { describe, expect, it } from 'vitest';
import type { Catalogue } from './catalogue/catalogue-schema.js';
import type { Condition } from './condition.js';
import { evaluate } from './condition.js';
import { ReferenceEntrySchema } from './guide-schema.js';
import { openAfter, REVEAL_ONLY_PREFIX, revealOnly, unpairedUnprovenGates } from './ref-gates.js';
import { spoilerProblems, spoilerView } from './spoilers.js';
import type { GameState } from './types-schema.js';

const state = (
    flags: Record<string, boolean>,
    counters: Record<string, number> = {},
): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'village',
    position: null,
    inventory: [],
    objectives: {},
    flags,
    counters,
});
const empty: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    pinRules: [],
    chips: [],
};
const entry = (id: string, title: string, revealWhen?: Condition, summary?: string) =>
    ReferenceEntrySchema.parse({ id, title, revealWhen, summary });
const catOf = (...entries: Array<ReturnType<typeof entry>>): Catalogue => ({
    ...empty,
    reference: [{ id: 's', title: 'Story', entries }],
});

describe('revealOnly (SPOILERS-32)', () => {
    it('SPOILERS-32: reads unknown whatever the state holds, so only Reveal opens it', () => {
        const gate = revealOnly('arc-two');
        const states: GameState[] = [
            state({}),
            state({ 'arc-two': true, arc_two: true }),
            state({ 'arc-two': false }),
        ];
        for (const s of states) expect(evaluate(gate, s, {})).toBe('unknown');
        /* unknown is a "?" below level 3 */
        expect(spoilerView('left', { found: 'none', safe: 'unknown', kind: 'title' })).toBe(
            'masked',
        );
    });
    it('SPOILERS-32: two parts are two gates, and the flag is not one a state carries', () => {
        expect(revealOnly('a')).not.toEqual(revealOnly('b'));
        expect(revealOnly('a')).toEqual({ flag: `${REVEAL_ONLY_PREFIX}a` });
    });
});

describe('openAfter (SPOILERS-33)', () => {
    const gate = openAfter('door_bit', { atLeast: { counter: 'stars', gte: 8 } });
    const rows: Array<[string, GameState, string]> = [
        ['bit and stars', state({ door_bit: true }, { stars: 8 }), 'met'],
        ['bit, one star short', state({ door_bit: true }, { stars: 7 }), 'unmet'],
        ['stars, bit clear', state({ door_bit: false }, { stars: 8 }), 'unmet'],
        ['stars, bit unread', state({}, { stars: 8 }), 'unknown'],
        ['bit read, stars unread', state({ door_bit: true }), 'unknown'],
        ['bit unread, stars short', state({}, { stars: 3 }), 'unmet'],
    ];
    it.each(rows)('SPOILERS-33: %s is %s', (_n, s, want) => {
        expect(evaluate(gate, s, {})).toBe(want);
    });
});

describe('unpairedUnprovenGates (SPOILERS-34)', () => {
    const proven: Condition = { counter: 'stars', gte: 1 };
    const rows: Array<[string, Condition | undefined, number]> = [
        ['no gate', undefined, 0],
        ['the unproven flag alone', { flag: 'bit' }, 1],
        ['paired by openAfter', openAfter('bit', { atLeast: proven }), 0],
        ['the flag twice, unpaired', { all: [{ flag: 'bit' }, { flag: 'bit' }] }, 1],
        ['in an any, which opens it alone', { any: [{ flag: 'bit' }, proven] }, 1],
        ['under a not', { not: { flag: 'bit' } }, 1],
        ['an any inside a paired all', { all: [{ any: [{ flag: 'bit' }, proven] }, proven] }, 0],
        ['a proven flag only', { flag: 'seen' }, 0],
        ['a revealOnly gate', revealOnly('part'), 0],
        [
            'an all under a not, which opens when the flag reads false',
            { not: { all: [{ flag: 'bit' }, proven] } },
            1,
        ],
        [
            'an any under a not, which needs the proven half false too',
            { not: { any: [{ flag: 'bit' }, proven] } },
            0,
        ],
        [
            'a not of a not of a paired all',
            { not: { not: openAfter('bit', { atLeast: proven }) } },
            0,
        ],
        ['nested pairing', { all: [{ all: [{ flag: 'bit' }, proven] }] }, 0],
    ];
    /* a part that reads an unproven flag may itself hold a proven condition that must hold */
    const other: Condition = { flag: 'bit2' };
    const nested: Array<[string, Condition, number]> = [
        [
            'a paired all one level down',
            { all: [{ flag: 'bit' }, openAfter('bit2', { atLeast: proven })] },
            0,
        ],
        ['the issue shape', { all: [{ flag: 'bit' }, { all: [other, proven] }] }, 0],
        ['an unproven pair one level down', { all: [{ flag: 'bit' }, { all: [other, other] }] }, 2],
        [
            'an any one level down, proven half beside',
            { all: [{ flag: 'bit' }, { any: [other, proven] }] },
            2,
        ],
        [
            'an any one level down, both proven',
            { all: [{ flag: 'bit' }, { any: [proven, { flag: 'seen' }] }] },
            0,
        ],
        [
            'an any one level down, both unproven',
            { all: [{ flag: 'bit' }, { any: [other, other] }] },
            2,
        ],
        [
            'a not one level down, over an any with a proven half',
            { all: [{ flag: 'bit' }, { not: { any: [other, proven] } }] },
            0,
        ],
        [
            'a not one level down, over an all with a proven half',
            { all: [{ flag: 'bit' }, { not: { all: [other, proven] } }] },
            2,
        ],
        [
            'two levels down',
            { all: [{ flag: 'bit' }, { all: [other, { all: [other, proven] }] }] },
            0,
        ],
        [
            'three levels down',
            {
                all: [
                    { flag: 'bit' },
                    { all: [{ all: [other, { all: [other, proven] }] }, other] },
                ],
            },
            0,
        ],
        [
            'two levels down, never proven',
            { all: [{ flag: 'bit' }, { all: [other, { all: [other, other] }] }] },
            2,
        ],
        [
            'an any over a paired all, flag beside',
            { any: [{ flag: 'bit' }, { all: [other, proven] }] },
            1,
        ],
        [
            'an any of two paired alls',
            { any: [{ all: [{ flag: 'bit' }, proven] }, { all: [other, proven] }] },
            0,
        ],
        [
            'a not over a not, one level down',
            { all: [{ flag: 'bit' }, { not: { not: { all: [other, proven] } } }] },
            0,
        ],
        [
            'a not over a proven-less not, one level down',
            { all: [{ flag: 'bit' }, { not: { not: { all: [other, other] } } }] },
            2,
        ],
        /* the proven-flag leaf: a flag outside `unproven` is a proven condition at any depth */
        ['a proven flag beside the unproven one', { all: [{ flag: 'bit' }, { flag: 'seen' }] }, 0],
        [
            'an any of two proven flags one level down',
            { all: [{ flag: 'bit' }, { any: [{ flag: 'seen' }, { flag: 'seen2' }] }] },
            0,
        ],
        /* Known blind spots: pairing is per condition, not a tautology check. These rows document
         * today's behaviour so a change to it is deliberate. */
        [
            'blind spot: one proven condition repeated in both senses passes as paired',
            { all: [{ flag: 'bit' }, { all: [proven, { not: proven }] }] },
            0,
        ],
        [
            'blind spot: contradictory reads of the unproven flag are still listed',
            { all: [{ flag: 'bit' }, { not: { flag: 'bit' } }] },
            1,
        ],
    ];
    it.each(nested)('SPOILERS-34: nested, %s', (_n, gate, count) => {
        const list = unpairedUnprovenGates(catOf(entry('e', 'Entry', gate)), ['bit', 'bit2']);
        expect(list).toHaveLength(count);
    });
    it.each(rows)('SPOILERS-34: %s lists %i', (_n, gate, count) => {
        const list = unpairedUnprovenGates(catOf(entry('e', 'Entry', gate)), ['bit']);
        expect(list).toHaveLength(count);
    });
    it('SPOILERS-34: names the entry and the flag; reads the item guide too', () => {
        const cat: Catalogue = { ...catOf(), itemGuide: [entry('g', 'Guide', { flag: 'bit' })] };
        expect(unpairedUnprovenGates(cat, ['bit'])).toEqual([
            'reference g: revealWhen reads the unproven flag "bit" with no proven condition beside it',
        ]);
    });
});

describe('spoilerProblems entry names (SPOILERS-35)', () => {
    const gate: Condition = { flag: 'met_snacker' };
    const cat = (summary: string): Catalogue =>
        catOf(
            entry('snacker', 'Snacker, the shark of the bay', gate),
            entry('tip', 'A tip', undefined, summary),
        );
    it('SPOILERS-35: a bare name slips past the title scan, and entryNames catches it', () => {
        const c = cat('Feed Snacker the fish.');
        expect(spoilerProblems(c)).toEqual([]);
        expect(spoilerProblems(c, { entryNames: true })).toEqual([
            'reference tip: "Feed Snacker the fish." names reference snacker ("Snacker"), which revealWhen gates',
        ]);
    });
    it('SPOILERS-35: a name the pack draws anyway is allowed, in any case', () => {
        const c = cat('Feed snacker the fish.');
        expect(spoilerProblems(c, { entryNames: true, allowedNames: ['Snacker'] })).toEqual([]);
        expect(spoilerProblems(c, { entryNames: true, allowedNames: ['Other'] })).toHaveLength(1);
    });
    it('SPOILERS-35: a title with no comma is its own name, and an entry never names itself', () => {
        const c = catOf(entry('a', 'Snacker', gate, 'About Snacker.'));
        expect(spoilerProblems(c, { entryNames: true })).toEqual([]);
    });
    it("SPOILERS-35: text under the entry's own gate may name it", () => {
        const c = catOf(
            entry('snacker', 'Snacker, the shark', gate),
            entry('tip', 'A tip', gate, 'Feed Snacker.'),
        );
        expect(spoilerProblems(c, { entryNames: true })).toEqual([]);
    });
});
