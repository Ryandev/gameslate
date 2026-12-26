import type { MapLayer } from '@gameslate/sdk';
import { useSpoilers } from '../widgets/Spoilers.js';
import { floorUnvisited } from './floorUnvisited.js';
import type { MapPanelProps } from './map-types.js';
import type { MapPartProps } from './MapPanelParts.js';

/* MAP-377, MAP-387: the line for a floor the player hasn't been on. With no position read the floor they
 * are "on" is a guess (and may be one the floor list hides, SPOILERS-42): nothing is said. */
export function MapFloorUnvisited(p: {
    p: Pick<MapPanelProps, 'gameState' | 'positionRef'>;
    activeLayer: MapLayer;
    playerLayer: MapLayer;
    v: Pick<MapPartProps['v'], 'vectorFloorplan'>;
}) {
    const { scope } = useSpoilers();
    const plan = p.v.vectorFloorplan;
    const unvisited = floorUnvisited({
        layer: p.activeLayer,
        level: scope.level,
        state: p.p.gameState,
        playerHere: p.activeLayer.id === p.playerLayer.id,
        drawnCells: plan ? plan.shapes.flatMap(s => (s.cell === undefined ? [] : [s.cell])) : null,
    });
    if (p.p.positionRef.current === null || p.playerLayer.name === '' || !unvisited) return null;
    return <FloorUnvisitedLine />;
}

/** The line itself, its own row at the bottom of the Map's top bar (MAP-387); the offline layout
 * check draws it too. */
export function FloorUnvisitedLine() {
    return (
        <div className="map-floor-unvisited-row">
            <p className="empty-note map-floor-unvisited" role="status">
                You haven&apos;t been on this floor yet.
            </p>
        </div>
    );
}
