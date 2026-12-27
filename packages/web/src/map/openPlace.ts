import type { AppModel } from '../hooks/useAppModel.js';
import { openPlaceMap } from '../hooks/useViewedArea.js';

/** What the Map's pin cards need to offer "Open map" (MAP-499): which places have a map to open,
 * and the way to open one as a visited place. The player's own place is not offered: its map is
 * the one shown. */
export function openPlaceOf(
    m: Pick<AppModel, 'manifest' | 'gameId' | 'gameState' | 'shell' | 'live'>,
) {
    const here = m.gameState?.locationId;
    return {
        hasMap: (placeId: string) =>
            placeId !== here && m.manifest?.locations[placeId]?.map !== undefined,
        open: (placeId: string) =>
            openPlaceMap(
                {
                    gameId: m.gameId,
                    setViewedArea: m.shell.setViewedArea,
                    showSpotlight: m.live.showSpotlight,
                    followNow: m.shell.followMemo.now,
                },
                placeId,
            ),
    };
}
