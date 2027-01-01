import { effectiveLandmarkKind, type MapLandmark } from '@mabelguide/sdk';
import type { PinnedWay } from '../nav/floorExits.js';

/** The ways to another floor that a pin drawn by name on the shown floor marks already (MAP-643): an
 * exit naming a floor of this place, held back ("?") or filtered out it is not drawn, so the tag stays. */
export function pinnedWays(
    pins: { landmarks: readonly MapLandmark[]; viewOf: (lm: MapLandmark) => string },
    here: string,
): PinnedWay[] {
    return pins.landmarks.flatMap(lm =>
        lm.opensFloor !== undefined &&
        effectiveLandmarkKind(lm) === 'exit' &&
        (lm.opensPlace === undefined || lm.opensPlace === here) &&
        pins.viewOf(lm) === 'shown'
            ? [{ floor: lm.opensFloor, cell: lm.cell }]
            : [],
    );
}
