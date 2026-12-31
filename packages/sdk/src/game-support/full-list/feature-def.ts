import type { FeatureGroup, MapSubgroup } from '../support-features.js';

/* What one feature of the full list holds (docs/specs/game-support.md, SUPPORT-44). */

/** The parts a player reads. `look` is a part of its own, and earns its points within the Manual's. */
export type FullGroup = FeatureGroup | 'look';

/** Whose number the whole is: `mabel`, the pack or the built map gives it; `game`, only the game
 * itself knows, so the record has to say it and where it came from. */
export type TotalFrom = 'mabel' | 'game';

/** How the mark is worked out, in words both a builder and a player can read. */
export type FeatureCount =
    /** `have` out of `of` */
    | { kind: 'share'; have: string; of: string; total: TotalFrom }
    /** a number that is enough by itself */
    | { kind: 'atLeast'; have: string; full: number }
    /** it is there or it isn't */
    | { kind: 'there'; what: string }
    /** no code can tell: somebody looks */
    | { kind: 'look'; why: string }
    /** the app gives it to every game, and it earns no points */
    | { kind: 'app' };

export interface FullFeatureDef {
    id: string;
    label: string;
    group: FullGroup;
    subgroup?: MapSubgroup;
    /** what a player gets, in one plain sentence */
    says: string;
    count: FeatureCount;
    /** when "not in this game" is a fair answer; null: it never is */
    notInGame: string | null;
    /** the feature this one is a part of: not in the game only when that one isn't either, and a gap
     * in both is told as one */
    comesWith?: string;
    /** the contract's fields it is made from, as `contractPaths` writes them; empty only for what the
     * app gives and for what somebody has to look at */
    fields: readonly string[];
}

export const share = (have: string, of: string, total: TotalFrom): FeatureCount => ({
    kind: 'share',
    have,
    of,
    total,
});
