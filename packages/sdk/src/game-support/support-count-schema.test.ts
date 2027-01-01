import { describe, expect, it } from 'vitest';
import { findFullFeature } from './full-list/full-list.js';
import type { FullFeatureDef } from './full-list/feature-def.js';
import {
    countProblem,
    countText,
    FeatureCountSchema,
    markForCount,
    type CountedEntry,
    type RecordedCount,
} from './support-count-schema.js';
import { parseSupportFile } from './support-file-schema.js';
import { sampleFile } from './testing/sample-file.js';

/* The count a record's entry carries (docs/specs/game-support.md, SUPPORT-49). */

const def = (id: string): FullFeatureDef => {
    const found = findFullFeature(id);
    if (!found) throw new Error(`no feature ${id}`);
    return found;
};
const GAME = def('ref.bosses');
const MABEL = def('map.tapExit');
const AT_LEAST = def('chat.suggestions');
const LIST = "the game's own list";
const names = (n: number) => Array.from({ length: n }, (_, i) => `Thing ${i + 1}`);
const problem = (
    of: FullFeatureDef,
    state: CountedEntry['state'],
    count?: RecordedCount,
    isHeld = true,
) => countProblem(of, { state, count }, isHeld);

describe("a feature's count", () => {
    it.each<[string, FullFeatureDef, CountedEntry['state'], RecordedCount]>([
        ['all of the game', GAME, 'yes', { have: 4, of: 4, from: LIST }],
        ['eight in ten', GAME, 'yes', { have: 8, of: 10, from: LIST, missing: names(2) }],
        ['an unknown total, a half', GAME, 'partial', { have: 28 }],
        ['an unknown total, with names', GAME, 'partial', { have: 2, missing: names(3) }],
        ['less than it could say', GAME, 'partial', { have: 4, of: 4, from: LIST }],
        ["Mabel's own total", MABEL, 'yes', { have: 9, of: 9 }],
        ['ten named of many', MABEL, 'no', { have: 1, of: 300, missing: names(10) }],
        ['a number enough by itself', AT_LEAST, 'yes', { have: 40 }],
    ])('SUPPORT-49: takes %s', (_, of, state, count) => {
        expect(problem(of, state, count)).toBeUndefined();
    });

    it.each<[string, FullFeatureDef, Required<CountedEntry>, string]>([
        [
            'a yes on an unknown total',
            GAME,
            { state: 'yes', count: { have: 28 } },
            "total isn't known",
        ],
        [
            'a yes on too few',
            GAME,
            { state: 'yes', count: { have: 7, of: 10, from: LIST, missing: names(3) } },
            '7 of 10',
        ],
        [
            'a half on next to nothing',
            GAME,
            { state: 'partial', count: { have: 0, of: 5, from: LIST, missing: names(5) } },
            '"no" at most',
        ],
        ['a total from nowhere', GAME, { state: 'yes', count: { have: 4, of: 4 } }, 'needs `from`'],
        [
            'a source with no total',
            GAME,
            { state: 'partial', count: { have: 4, from: LIST } },
            'no `of`',
        ],
        [
            'more than all',
            GAME,
            { state: 'yes', count: { have: 5, of: 4, from: LIST } },
            'more than all',
        ],
        [
            'a gap nobody named',
            GAME,
            { state: 'yes', count: { have: 9, of: 10, from: LIST } },
            'name each',
        ],
        [
            'a wide gap, few named',
            MABEL,
            { state: 'no', count: { have: 0, of: 30, missing: names(9) } },
            'at least 10',
        ],
        [
            'more names than the gap',
            MABEL,
            { state: 'yes', count: { have: 9, of: 10, missing: names(2) } },
            'where 1 are',
        ],
        [
            'one name twice',
            GAME,
            { state: 'partial', count: { have: 1, missing: ['A', 'A'] } },
            'twice',
        ],
        [
            "no total where it is Mabel's",
            MABEL,
            { state: 'partial', count: { have: 9 } },
            'needs `of`',
        ],
        [
            "a source for Mabel's own",
            MABEL,
            { state: 'yes', count: { have: 9, of: 9, from: LIST } },
            'takes no `from`',
        ],
        [
            'a whole for a bare number',
            AT_LEAST,
            { state: 'yes', count: { have: 40, of: 40 } },
            'only `have`',
        ],
        [
            'a count of what is there or not',
            def('map.partners'),
            { state: 'yes', count: { have: 1 } },
            'takes no count',
        ],
        [
            "a count of what isn't in the game",
            GAME,
            { state: 'na', count: { have: 1 } },
            'nothing to count',
        ],
    ])('SUPPORT-49: refuses %s', (_, of, { state, count }, words) => {
        expect(problem(of, state, count)).toContain(words);
    });

    it('SUPPORT-49: a yes or a partial on any share needs the count, where it is held to it', () => {
        for (const state of ['yes', 'partial'] as const)
            for (const of of [GAME, MABEL]) {
                expect(problem(of, state)).toContain(`is "${state}" with no count`);
                expect(problem(of, state, undefined, false)).toBeUndefined();
            }
        for (const state of ['no', 'na'] as const) expect(problem(MABEL, state)).toBeUndefined();
        expect(problem(AT_LEAST, 'yes')).toBeUndefined();
    });

    it('SUPPORT-49: a count says how many its whole leaves out, where it leaves any', () => {
        const count = { have: 4, of: 4, leftOut: 3 };
        expect(problem(def('missions.collectiblesOnMap'), 'yes', count)).toBeUndefined();
        expect(problem(MABEL, 'yes', count)).toContain('takes no `leftOut`');
    });

    it("SUPPORT-49: says what is known when the game's total isn't", () => {
        expect(countText({ have: 28 })).toBe("Mabel has 28, the game's total isn't known");
        expect(countText({ have: 4, of: 10 })).toBe('4 of 10');
        expect(markForCount(GAME, { have: 0 })).toBe('no');
        expect(markForCount(AT_LEAST, { have: 1 })).toBe('partial');
    });

    it('SUPPORT-49: names and sources are words for players', () => {
        const count = { have: 1, of: 2, from: LIST, missing: ['The Tower'] };
        expect(FeatureCountSchema.safeParse(count).success).toBe(true);
        expect(FeatureCountSchema.safeParse({ ...count, from: 'foes.json' }).success).toBe(false);
        expect(FeatureCountSchema.safeParse({ ...count, missing: [] }).success).toBe(false);
        expect(FeatureCountSchema.safeParse({ ...count, seen: 'x' }).success).toBe(false);
    });
});

describe('a record with counts', () => {
    const withEntry = (id: string, entry: object) => {
        const base = sampleFile();
        return () =>
            parseSupportFile(
                JSON.stringify({ ...base, features: { ...base.features, [id]: entry } }),
            );
    };
    const seen = 'a run of the game';

    it('SUPPORT-49: keeps the count of an entry, and refuses a wrong one by its feature', () => {
        const count = { have: 4, of: 4, from: LIST };
        const file = withEntry('ref.bosses', { state: 'yes', seen, count })();
        expect(file.features['ref.bosses']?.count).toEqual(count);
        expect(withEntry('ref.bosses', { state: 'yes', seen, count: { have: 4 } })).toThrow(
            /features\.ref\.bosses\.count: is "yes"/,
        );
    });

    it('SUPPORT-49: a record on the 66 needs the total only for the 31 it lacks', () => {
        expect(withEntry('ref.bosses', { state: 'yes', seen })).toThrow('no count');
        expect(withEntry('ref.enemies', { state: 'yes', seen })).not.toThrow();
    });
});
