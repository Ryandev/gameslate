import type { AppModel } from '../hooks/useAppModel.js';
import type { MapLandmark } from '@mabelguide/sdk';
import { floorOfWayBack, type CameFrom } from './exitTap.js';
import type { MapPanelProps } from './map-types.js';
import { openPlaceMap, type ShownPlaceModel } from '../hooks/useViewedArea.js';

/** What the Map's pin cards need to offer "Open map" (MAP-499): which places have a map to open,
 * and the way to open one as a visited place. The player's own place is offered too: it goes back
 * to their own floor, with Follow on, as the way back from a visited place does. */
export function openPlaceOf(
    m: Pick<AppModel, 'manifest' | 'gameId' | 'gameState'> & ShownPlaceModel,
) {
    const here = m.gameState?.locationId;
    const memo = m.shell.followMemo;
    return {
        hasMap: (placeId: string) => m.manifest?.locations[placeId]?.map !== undefined,
        open: (placeId: string, cameFrom?: CameFrom, exit?: MapLandmark) => {
            if (placeId === here) {
                memo.resume.current = true;
                memo.layer.current = null;
                m.shell.setViewedArea(null);
                m.live.showSpotlight(null);
                return;
            }
            const visit = m.shell.viewedArea;
            const before = visit?.gameId === m.gameId ? visit : null;
            openPlaceMap(
                {
                    gameId: m.gameId,
                    setViewedArea: m.shell.setViewedArea,
                    showSpotlight: m.live.showSpotlight,
                    followNow: memo.now,
                    wasFollowing: before?.wasFollowing,
                    askedFor: cameFrom && (before?.askedFor ?? before?.locationId),
                },
                placeId,
                cameFrom && {
                    cameFrom,
                    /* a floor the exit names is where it opens (MAP-639), not the floor of the way back */
                    layerId:
                        exit?.opensFloor ??
                        (exit && floorOfWayBack(m.manifest, { to: placeId, from: cameFrom, exit })),
                },
            );
        },
    };
}

/** The panel's props with "Open map" on the player's own place handled by the panel itself: at
 * home no place is visited, so what it must do is the Map's own (their floor, Follow on). */
export function withOwnPlaceOpening(p: MapPanelProps, showOwn: () => void): MapPanelProps {
    const { openPlace } = p;
    if (!openPlace || p.viewing) return p;
    return {
        ...p,
        openPlace: {
            hasMap: openPlace.hasMap,
            open: (id, from, exit) =>
                id === p.locationId ? showOwn() : openPlace.open(id, from, exit),
        },
    };
}
