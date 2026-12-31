import type { MapLayer } from '@mabelguide/sdk';
import { ownFloors } from '../session/sharedLayers.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { floorUnvisited, noMapYet } from './floorUnvisited.js';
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

/** MAP-582: whether every floor of the place is held back, so there is no map to draw yet. */
export function useNoMapYet(
    p: Pick<MapPanelProps, 'gameState' | 'mapConfig'>,
    activeLayer: MapLayer,
    v: Pick<MapPartProps['v'], 'vectorFloorplan'>,
): boolean {
    const { scope } = useSpoilers();
    const plan = v.vectorFloorplan;
    return noMapYet({
        floors: ownFloors(p.mapConfig.layers),
        shownId: activeLayer.id,
        level: scope.level,
        state: p.gameState,
        drawnCells: plan ? plan.shapes.flatMap(s => (s.cell === undefined ? [] : [s.cell])) : null,
    });
}

/** What the Map says when every floor of the place is held back (MAP-582): one strip under the
 * place's name, in the top bar's own row as MAP-387's line is (so no pin, name or door lies under
 * it), and nothing of where the map is found, which would be a spoiler. */
export function NoMapYet(p: {
    p: Pick<MapPanelProps, 'gameState' | 'mapConfig'>;
    activeLayer: MapLayer;
    v: Pick<MapPartProps['v'], 'vectorFloorplan'>;
}) {
    if (!useNoMapYet(p.p, p.activeLayer, p.v)) return null;
    return (
        <div className="map-floor-unvisited-row map-no-map-yet">
            <p className="empty-note map-floor-unvisited" role="status">
                Nothing of this place is drawn yet. It shows here as you find it in the game.
            </p>
        </div>
    );
}
