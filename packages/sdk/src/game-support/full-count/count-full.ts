import type { SupportFile } from '../support-file-schema.js';
import type { RecordedCount } from '../support-count-schema.js';
import { findFullFeature, isHeldToFullList } from '../full-list/full-list.js';
import { findReason, NOT_IN_GAME } from '../full-list/not-in-game.js';
import type { FullFeatureDef } from '../full-list/feature-def.js';
import { COUNTED_WITH_MAPS } from './counted-ids.js';
import { findEnemyPin } from './count-pins.js';
import type { BuiltGame, FoundCount, FoundCounts } from './count-input.js';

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

/* the numbers a record gives against those found */
export function numberProblem(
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
export function notThereProblem(
    { have, listed }: FoundCount,
    words: string | undefined,
): string | undefined {
    const reason = findReason(words);
    if (reason?.isNeverOnMap) return undefined;
    const found = reason === undefined || reason.isLacking ? have : listed;
    return found > 0 ? `is "na", but the code finds ${found}` : undefined;
}

export interface Against {
    found: FoundCount;
    isHeld: boolean;
    /** why the record says it isn't in the game */
    reason: string | undefined;
}

export type Answered = Pick<SupportFile, 'features' | 'notInGameReasons'>;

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
