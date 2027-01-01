import { FEATURE_IDS, GROUP_LABEL, type FeatureGroup } from '../support-features.js';
import type { FullFeatureDef, FullGroup } from './feature-def.js';
import { ITEMS } from './items.js';
import { LOOK_MANUAL_CHAT } from './look-manual-chat.js';
import { MAP_GROUND } from './map-ground.js';
import { MAP_MARKS } from './map-marks.js';
import { MISSIONS } from './missions.js';

/*
 * Every feature a game can have (docs/specs/game-support.md, SUPPORT-44; #1346): the 66 of
 * `FEATURE_LIST` under their own ids, some with a clearer meaning, and the ones it never named. The
 * stars, the site and a record with no `list` go on reading `FEATURE_LIST` (SUPPORT-45).
 */
export const FULL_FEATURE_LIST = [
    ...MAP_GROUND,
    ...MAP_MARKS,
    ...ITEMS,
    ...MISSIONS,
    ...LOOK_MANUAL_CHAT,
] as const satisfies readonly FullFeatureDef[];

export const FULL_FEATURE_IDS: readonly string[] = FULL_FEATURE_LIST.map(f => f.id);

/** The parts, in the order a list shows them. */
export const FULL_GROUPS = ['map', 'items', 'missions', 'look', 'ref', 'chat'] as const;

export const FULL_GROUP_LABEL: Record<FullGroup, string> = { ...GROUP_LABEL, look: 'The look' };

/** Whose points a part shares: the five weights are the maintainer's, so the look has none of its own. */
export const scoredWith = (group: FullGroup): FeatureGroup => (group === 'look' ? 'ref' : group);

/** One feature of the list, or undefined for an id it doesn't hold. */
export const findFullFeature = (id: string): FullFeatureDef | undefined =>
    FULL_FEATURE_LIST.find(f => f.id === id);

/** Whether a record's answer is held to the full list's rules: every id of a record that answers it
 * whole (`featureList: 2`), and in any record the ids the 66 lack. */
export const isHeldToFullList = (id: string, list: 2 | undefined): boolean =>
    list === 2 || !FEATURE_IDS.includes(id);
