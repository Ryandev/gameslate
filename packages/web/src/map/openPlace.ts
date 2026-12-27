import type { AppModel } from '../hooks/useAppModel.js';
import { openPlaceMap } from '../hooks/useViewedArea.js';

/** What the Map's pin cards need to offer "Open map" (MAP-499): which places have a map to open,
 * and the way to open one as a visited place. The player's own place is offered too: it goes back
 * to their own floor, with Follow on, as the way back from a visited place does. */
export function openPlaceOf(
    m: Pick<AppModel, 'manifest' | 'gameId' | 'gameState' | 'shell' | 'live'>,
) {
    const here = m.gameState?.locationId;
    const memo = m.shell.followMemo;
    return {
        hasMap: (placeId: string) => m.manifest?.locations[placeId]?.map !== undefined,
        open: (placeId: string) => {
            if (placeId === here) {
                memo.resume.current = true;
                memo.layer.current = null;
                m.shell.setViewedArea(null);
                m.live.showSpotlight(null);
                return;
            }
            openPlaceMap(
                {
                    gameId: m.gameId,
                    setViewedArea: m.shell.setViewedArea,
                    showSpotlight: m.live.showSpotlight,
                    followNow: memo.now,
                },
                placeId,
            );
        },
    };
}
