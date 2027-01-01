import { scorePercent } from '../support-stars.js';
import type { SupportFile } from '../support-file-schema.js';
import { FULL_FEATURE_LIST, scoredWith } from './full-list.js';

/**
 * What a record scores on the full list, 0 to 100, by the same weights (SUPPORT-46). Nothing a player
 * sees reads this yet: it is for setting a game's two scores side by side. A feature the record
 * doesn't answer counts as `no`, and what the app gives every game earns nothing.
 */
export const fullListPercent = (file: Pick<SupportFile, 'features'>): number =>
    scorePercent(
        FULL_FEATURE_LIST.filter(f => f.count.kind !== 'app').map(f => ({
            group: scoredWith(f.group),
            state: file.features[f.id]?.state ?? 'no',
        })),
    );
