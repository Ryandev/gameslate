import type { MapLayer } from '@gameslate/sdk';
import { useSpoilers } from '../widgets/Spoilers.js';
import { floorUnvisited } from './floorUnvisited.js';
import type { MapPanelProps } from './map-types.js';

/* MAP-377: the line over a floor the player hasn't been on. The player is on the shown floor only
 * with a position read: with none, the floor they are "on" is a guess. */
export function MapFloorUnvisited(p: {
    p: Pick<MapPanelProps, 'gameState' | 'positionRef'>;
    activeLayer: MapLayer;
    playerLayer: MapLayer;
}) {
    const { scope } = useSpoilers();
    const unvisited = floorUnvisited({
        layer: p.activeLayer,
        level: scope.level,
        state: p.p.gameState,
        playerHere: p.activeLayer.id === p.playerLayer.id && p.p.positionRef.current !== null,
    });
    if (!unvisited) return null;
    return (
        <p className="empty-note map-floor-unvisited" role="status">
            You haven&apos;t been on this floor yet.
        </p>
    );
}
