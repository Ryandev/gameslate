import { resolveNamedConditions } from '../../catalogue/resolve-named-conditions.js';
import { markForShare } from '../counted-mark.js';
import type { CountedMark } from '../counted-mark.js';
import type { Features } from '../support-features-schema.js';
import { countText, isMoreThan, markForCount } from '../support-count-schema.js';
import { findFullFeature } from '../full-list/full-list.js';
import type { FullFeatureDef } from '../full-list/feature-def.js';
import { countLists } from './count-lists-schema.js';
import { countManual } from './count-manual.js';
import { countPins } from './count-pins.js';
import type { FoundCount, FoundCounts, FullCountInput } from './count-input.js';
import { notThereProblem, numberProblem, recordedCount } from './count-full.js';
import type { Against, Answered } from './count-full.js';

/**
 * What code can count of the full list (docs/specs/game-support.md, SUPPORT-50): how many there are and
 * which are missing. An id with no entry is one no code counts, or one that needs the built maps.
 */
export function countFullList(input: FullCountInput): FoundCounts {
    /* a pack tells some of its conditions once, by name: nothing below can read those */
    const whole = { ...input, catalogue: resolveNamedConditions(input.catalogue) };
    return { ...countPins(whole), ...countLists(whole), ...countManual(whole) };
}

/* the mark of what was found among what Mabel itself lists, whatever the game has */
function markForFound(def: FullFeatureDef, { have, listed }: FoundCount): CountedMark {
    if (def.count.kind === 'share') return markForShare(have, listed);
    if (def.count.kind === 'atLeast') return markForCount(def, { have });
    return have > 0 ? 'yes' : 'no';
}

const markProblem = (
    state: CountedMark,
    most: CountedMark,
    { have, listed }: FoundCount,
): string | undefined =>
    isMoreThan(state, most)
        ? `is "${state}", but the code finds ${have} of ${listed}: "${most}" at most`
        : undefined;

/* one feature's entry against what was found of it */
function entryProblem(
    def: FullFeatureDef,
    entry: Features[string],
    { found, isHeld, reason }: Against,
): string | undefined {
    const { state, count } = entry;
    if (state === 'na') return notThereProblem(found, reason);
    const wrong = count === undefined ? undefined : numberProblem(def, count, found);
    if (wrong !== undefined) return wrong;
    if (!isHeld && count === undefined) {
        /* a pack that files its things another way lists none here: that says nothing of the game */
        return found.listed === 0 ? undefined : markProblem(state, markForFound(def, found), found);
    }
    /* the total of the game is the record's to say; the rest is what was found */
    const known = def.count.kind === 'share' && def.count.total === 'game' ? count : undefined;
    const now = recordedCount(def, found, known);
    const most = def.count.kind === 'there' ? markForFound(def, found) : markForCount(def, now);
    return isMoreThan(state, most)
        ? `is "${state}", but the code finds ${countText(now)}: "${most}" at most`
        : undefined;
}

/**
 * A record's entries against the count (SUPPORT-51): a problem for one with a count that isn't what the
 * code finds, for every feature of a record on the full list, and for the ids the 66 lack. An old id
 * with no count gives a note, as it always did.
 */
export function compareWithFullCount(
    { features, notInGameReasons }: Answered,
    found: FoundCounts,
    isHeld: (id: string) => boolean,
): { problems: string[]; notes: string[] } {
    const problems: string[] = [];
    const notes: string[] = [];
    for (const [id, count] of Object.entries(found)) {
        const def = findFullFeature(id);
        const entry = features[id];
        if (def === undefined || entry === undefined || count === undefined) continue;
        const problem = entryProblem(def, entry, {
            found: count,
            isHeld: isHeld(id),
            reason: notInGameReasons[id],
        });
        if (problem === undefined) continue;
        (entry.count !== undefined || isHeld(id) ? problems : notes).push(`${id} ${problem}`);
    }
    return { problems, notes };
}
