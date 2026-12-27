import { useMemo } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import type { useViewedAreaOf } from '../hooks/useViewedArea.js';
import { withSharedFloors } from '../session/sharedLayers.js';

/** The map the Map draws: the viewed place's, or the player's own, with the floors the game
 * declares once added after the place's own (MAP-501). */
export function useMapWithSharedFloors(
    m: Pick<AppModel, 'manifest' | 'gameState' | 'locMap'>,
    viewed: ReturnType<typeof useViewedAreaOf>,
) {
    const placeId = viewed?.locationId ?? m.gameState?.locationId ?? '';
    const shown = viewed?.mapConfig ?? m.locMap;
    const { manifest } = m;
    return useMemo(
        () => (shown ? withSharedFloors(manifest, placeId, shown) : undefined),
        [manifest, placeId, shown],
    );
}
