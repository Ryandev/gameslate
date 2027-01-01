import { z } from 'zod';
import { duplicates } from '../arrays.js';
import { markForShare, type CountedMark } from './counted-mark.js';
import type { FullFeatureDef } from './full-list/feature-def.js';
import type { FeatureValue } from './support-features.js';
import { NAME_MAX_CHARS } from './support-text.js';
import { playerText } from './support-text-schema.js';

/*
 * The count a feature's entry can carry (docs/specs/game-support.md, SUPPORT-49): how many there are,
 * of how many, where that total comes from, and which ones are missing, by name.
 */

/** With more missing than this, naming the first ones is enough. */
export const NAMES_ASKED = 10;
const NAMES_MAX = 400;

const Whole = z.number().int().nonnegative();

export const FeatureCountSchema = z
    .object({
        have: Whole,
        /** the whole; left out while nobody knows it */
        of: Whole.min(1).optional(),
        /** where the game's own total comes from, in words for players */
        from: playerText(NAME_MAX_CHARS).optional(),
        /** the ones missing, by name */
        missing: z.array(playerText(NAME_MAX_CHARS)).min(1).max(NAMES_MAX).optional(),
        /** how many the whole leaves out, where the feature's count leaves any out */
        leftOut: Whole.min(1).optional(),
    })
    .strict();
export type RecordedCount = z.infer<typeof FeatureCountSchema>;

const RANK: Record<CountedMark, number> = { no: 0, partial: 1, yes: 2 };
export const isMoreThan = (a: CountedMark, b: CountedMark): boolean => RANK[a] > RANK[b];

/** The highest mark a count allows. With the total unknown it is a half, whatever there is. */
export function markForCount(def: FullFeatureDef, count: RecordedCount): CountedMark {
    if (def.count.kind === 'atLeast') {
        if (count.have >= def.count.full) return 'yes';
        return count.have > 0 ? 'partial' : 'no';
    }
    if (count.of === undefined) return count.have > 0 ? 'partial' : 'no';
    return markForShare(count.have, count.of);
}

/** A count in a line: "4 of 10", or what is known when the whole isn't. */
export const countText = (count: Pick<RecordedCount, 'have' | 'of'>): string =>
    count.of === undefined
        ? `Mabel has ${count.have}, the game's total isn't known`
        : `${count.have} of ${count.of}`;

/* which of the count's parts this feature takes */
function shapeProblem(def: FullFeatureDef, count: RecordedCount): string | undefined {
    const { kind } = def.count;
    const leavesOut = kind === 'share' ? def.count.leavesOut : undefined;
    if (count.leftOut !== undefined && leavesOut === undefined)
        return 'leaves nothing out: it takes no `leftOut`';
    if (kind === 'atLeast') {
        const rest = [count.of, count.from, count.missing].some(v => v !== undefined);
        return rest ? 'has a number that is enough by itself: give only `have`' : undefined;
    }
    if (kind !== 'share') return 'is not a share of anything: it takes no count';
    if (def.count.total === 'mabel') {
        if (count.of === undefined) return "needs `of`: the total is Mabel's own, so it is known";
        return count.from === undefined ? undefined : "takes no `from`: the total is Mabel's own";
    }
    if (count.of !== undefined && count.from === undefined)
        return 'needs `from`: say where the total of the game comes from';
    return count.of === undefined && count.from !== undefined
        ? 'has a `from` and no `of`'
        : undefined;
}

/* the names against the numbers */
function namesProblem({ have, of, missing = [] }: RecordedCount): string | undefined {
    const twice = duplicates(missing);
    if (twice.length > 0) return `names ${twice.join(', ')} twice as missing`;
    if (of === undefined) return undefined;
    if (have > of) return `has ${have} of ${of}, which is more than all`;
    const gap = of - have;
    if (missing.length > gap) return `names ${missing.length} as missing where ${gap} are`;
    const asked = Math.min(gap, NAMES_ASKED);
    return missing.length < asked
        ? `is missing ${gap}: name ${gap > NAMES_ASKED ? `at least ${NAMES_ASKED}` : 'each'} in \`missing\``
        : undefined;
}

export interface CountedEntry {
    state: FeatureValue;
    count?: RecordedCount | undefined;
}

/**
 * What is wrong with an entry's count, or with having none. `isHeld`: a `yes` or a `partial` on a share
 * needs its count (every feature of a record on the full list, and the ids the 66 lack).
 */
export function countProblem(
    def: FullFeatureDef,
    { state, count }: CountedEntry,
    isHeld: boolean,
): string | undefined {
    if (count === undefined) {
        if (!isHeld || def.count.kind !== 'share' || state === 'no' || state === 'na')
            return undefined;
        const whole =
            def.count.total === 'game'
                ? "of the game's own total, and where that is from"
                : 'of all';
        return `is "${state}" with no count: say how many ${whole}`;
    }
    if (state === 'na') return 'is "na", so there is nothing to count';
    const problem = shapeProblem(def, count) ?? namesProblem(count);
    if (problem !== undefined) return problem;
    const most = markForCount(def, count);
    return isMoreThan(state, most)
        ? `is "${state}", but ${countText(count)} is "${most}" at most`
        : undefined;
}
