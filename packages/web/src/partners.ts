import type { GameState, MapLayer, Partner } from '@mabelguide/sdk';
import { withinFloorHeight } from './map/liveActors.js';

/* Co-op partners on the Map (COOP-05): which are drawn on the floor shown, and the colour each
 * takes. A partner is never kept or counted as the player's: this only reads the live state. */

/** A partner the Map draws: their number and where they stand in the place shown. */
export interface PartnerOnMap {
    player: number;
    x: number;
    y: number;
    z: number;
    /** absent: the game doesn't say which way they face, so no arrow is drawn */
    headingDeg?: number;
}

/** The theme's partner colours (`--partner-1` to `--partner-4` in styles.css). */
export const PARTNER_HUES = 4;

/** Which of the theme's partner colours player `n` takes: Player 2 the first, then in turn. */
export const partnerHue = (player: number): number => ((player - 2) % PARTNER_HUES) + 1;

/** How a partner is named on the Map, never by a name they chose (COOP-02). */
export const partnerLabel = (player: number): string => `Player ${player}`;

/*
 * Partners in the place the Map shows, with a position; on a map with several floors, only those
 * within the floor's height (a partner carries no room), and all of them on a floor that gives
 * no height, which can't tell them apart. A partner elsewhere isn't drawn.
 */
export function partnersOnMap(
    partners: GameState['partners'],
    locationId: string,
    floor: Pick<MapLayer, 'yRange'>,
    floorCount: number,
): PartnerOnMap[] {
    return (partners ?? []).flatMap((p: Partner) => {
        if (p.locationId !== locationId || p.position === undefined) return [];
        const { x, y, z, headingDeg } = p.position;
        if (!withinFloorHeight(y, floor, floorCount)) return [];
        return [{ player: p.player, x, y, z, ...(headingDeg === undefined ? {} : { headingDeg }) }];
    });
}
