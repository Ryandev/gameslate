import { FULL_FEATURE_LIST } from '../full-list/full-list.js';
import type { FullFeatureDef } from '../full-list/feature-def.js';
import type { RecordedCount } from '../support-count-schema.js';
import type { SupportFile } from '../support-file-schema.js';
import { recordedCount } from './count-full.js';
import type { FoundCount, FoundCounts } from './count-input.js';

/*
 * What a game doesn't have yet, one feature at a time and by name: where whoever fleshes out a game
 * starts (docs/specs/game-support.md, SUPPORT-52).
 */

export interface OpenFeature {
    def: FullFeatureDef;
    state: 'partial' | 'no' | 'not answered';
    /** the record's note, or what to do about it */
    remarks: string[];
    count?: RecordedCount | undefined;
}

export type Record66Or97 = Pick<SupportFile, 'features'>;

/* the count the code finds, else the one the record gives */
export const countOf = (
    def: FullFeatureDef,
    found: FoundCount | undefined,
    recorded: RecordedCount | undefined,
): RecordedCount | undefined =>
    found === undefined || (found.listed === 0 && recorded === undefined)
        ? recorded
        : recordedCount(def, found, recorded);

/** What the counts leave out of their whole, whatever the record answers: a `yes` is of the rest. */
export function leftOutLines({ features }: Record66Or97, found: FoundCounts): string[] {
    return FULL_FEATURE_LIST.flatMap(({ id, count }: FullFeatureDef) => {
        const leftOut = found[id]?.leftOut;
        if (leftOut === undefined || count.kind !== 'share' || count.leavesOut === undefined)
            return [];
        return [
            `${id} (${features[id]?.state ?? 'not answered'}) leaves out ${leftOut} ${count.leavesOut}`,
        ];
    });
}
