import { resolveNamedConditions } from '../../catalogue/resolve-named-conditions.js';
import { markForShare, type CountedMark } from '../counted-mark.js';
import type { Features } from '../support-features-schema.js';
import type { SupportFile } from '../support-file.js';
import {
    countText,
    isMoreThan,
    markForCount,
    type RecordedCount,
} from '../support-count-schema.js';
import { findFullFeature, isHeldToFullList } from '../full-list/full-list.js';
import { findReason, NOT_IN_GAME } from '../full-list/not-in-game.js';
import type { FullFeatureDef } from '../full-list/feature-def.js';
import { COUNTED_WITH_MAPS } from './counted-ids.js';
import { countLists } from './count-lists.js';
import { countManual } from './count-manual.js';
import { countPins, findEnemyPin, hasAnyPin } from './count-pins.js';
import type { BuiltGame, FoundCount, FoundCounts, FullCountInput } from './count-input.js';

/**
 * What code can count of the full list (docs/specs/game-support.md, SUPPORT-50): how many there are and
 * which are missing. An id with no entry is one no code counts, or one that needs the built maps.
 */
export function countFullList(input: FullCountInput): FoundCounts {
    /* a pack tells some of its conditions once, by name: nothing below can read those */
    const whole = { ...input, catalogue: resolveNamedConditions(input.catalogue) };
    return { ...countPins(whole), ...countLists(whole), ...countManual(whole) };
}

/** A found count as a record writes it, with the total the record knows when that is the game's own. */
export function recordedCount(
    def: FullFeatureDef,
    found: FoundCount,
    declared?: RecordedCount,
): RecordedCount {
    if (def.count.kind !== 'share') return { have: found.have };
    const isMabels = def.count.total === 'mabel';
    const of = isMabels ? found.listed : declared?.of;
    return {
        have: found.have,
        ...(of !== undefined && of > 0 ? { of } : {}),
        ...(!isMabels && of !== undefined && declared?.from !== undefined
            ? { from: declared.from }
            : {}),
        ...(found.missing.length > 0 ? { missing: found.missing } : {}),
        ...(found.leftOut === undefined ? {} : { leftOut: found.leftOut }),
    };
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

/* the numbers a record gives against those found */
function numberProblem(
    def: FullFeatureDef,
    count: RecordedCount,
    found: FoundCount,
): string | undefined {
    if (count.have !== found.have)
        return `says it has ${count.have}, but the code finds ${found.have}`;
    const [told, leftOut] = [count.leftOut ?? 0, found.leftOut ?? 0];
    if (told !== leftOut) return `says ${told} are left out, but the code leaves out ${leftOut}`;
    if (count.of !== undefined && def.count.kind === 'share') {
        if (def.count.total === 'mabel' && count.of !== found.listed)
            return `says ${count.of} in all, but the code finds ${found.listed}`;
        if (count.of < found.listed)
            return `says the game has ${count.of}, but Mabel alone lists ${found.listed}`;
    }
    return undefined;
}

/* "not in this game" against what was found: one that says there are none falls with the first the code
 * lists; one that says they lack something, and an older record's own words, with the first that has it;
 * one that says they are never on the Map only with a mark there (`fightsByChanceProblems`) */
function notThereProblem(
    { have, listed }: FoundCount,
    words: string | undefined,
): string | undefined {
    const reason = findReason(words);
    if (reason?.isNeverOnMap) return undefined;
    const found = reason === undefined || reason.isLacking ? have : listed;
    return found > 0 ? `is "na", but the code finds ${found}` : undefined;
}

interface Against {
    found: FoundCount;
    isHeld: boolean;
    /** why the record says it isn't in the game */
    reason: string | undefined;
}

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

type Answered = Pick<SupportFile, 'features' | 'notInGameReasons'>;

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

/** "Every fight starts by chance" where a built map marks an enemy (SUPPORT-47). Enemies that only a live
 * state shows are not seen here: the reason's proof stands for those. */
export function fightsByChanceProblems(
    { features, notInGameReasons }: Answered,
    built: BuiltGame | undefined,
): string[] {
    const { says } = NOT_IN_GAME.fightsByChance;
    const pin = built && findEnemyPin(built);
    if (pin === undefined) return [];
    return Object.entries(features)
        .filter(([id, { state }]) => state === 'na' && notInGameReasons[id] === says)
        .map(
            ([id]) => `${id} is "na" for "${says}", but the built maps mark an enemy: ${pin.label}`,
        );
}

/** A `no` on `map.routes` in a game that shows its player on a map: the case a pin would make wrong. */
export function isNoBesidePlayer({ features }: Pick<SupportFile, 'features'>): boolean {
    const position = features['map.playerPosition'];
    const isShown =
        position !== undefined &&
        (position.state === 'yes' ||
            position.state === 'partial' ||
            (position.count?.have ?? 0) > 0);
    return isShown && features['map.routes']?.state === 'no';
}

/** `map.routes` marked `no` where the app draws its line (SUPPORT-56): the game shows its player on a map
 * and a built map has a pin, and the app draws a straight line from the one to any of the other, which
 * the list counts as a half. Without built maps a pin can't be known, so nothing is said. */
export function straightLineProblems(
    file: Pick<SupportFile, 'features'>,
    built: BuiltGame | undefined,
): string[] {
    if (!isNoBesidePlayer(file) || built === undefined || !hasAnyPin(built)) return [];
    return [
        'map.routes is "no", but the app draws a straight line from the player to any pin of their place, and a straight line alone is a half: "partial" at least',
    ];
}

/** The marks nothing was compared with, by id: those the built maps would settle, and those no code
 * counts, which stand on what somebody saw (SUPPORT-51). `counted`: the ids settled another way. */
export function uncheckedMarks(
    { features, featureList }: Pick<SupportFile, 'features' | 'featureList'>,
    found: FoundCounts,
    counted: readonly string[] = [],
): { needMaps: string[]; uncounted: string[] } {
    const open = Object.entries(features).flatMap(([id, { state, count }]) => {
        const isApp = findFullFeature(id)?.count.kind === 'app';
        const isAsked = count !== undefined || isHeldToFullList(id, featureList);
        const isCounted = found[id] !== undefined || counted.includes(id);
        return isApp || !isAsked || state === 'no' || isCounted ? [] : [id];
    });
    return {
        needMaps: open.filter(id => COUNTED_WITH_MAPS.includes(id)),
        uncounted: open.filter(id => !COUNTED_WITH_MAPS.includes(id)),
    };
}
