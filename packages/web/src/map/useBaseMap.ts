import { useMemo } from 'react';
import { cellViewFor, layerHidesCells, type MapLayer } from '@gameslate/sdk';
import { useHeights } from '../hooks/useHeights.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { baseMapKind } from './MapLayers.js';
import { groundShading, medianHeightWithin, shadingReference } from './height-shade.js';
import type { MapPartProps } from './MapPanelParts.js';

/**
 * Which base map draws, which of its cells the spoiler level lets it draw (MAP-19), and how its
 * ground is shaded: by the player's height on their floor, by the ground of the floor picked
 * otherwise, or not at all when the SVG is drawn as it is (MAP-65, MAP-70, MAP-72).
 */
export function useBaseMap(
    p: MapPartProps['p'],
    v: MapPartProps['v'],
    activeLayer: MapLayer,
    playerLayer: MapLayer,
) {
    const { scope } = useSpoilers();
    const kind = baseMapKind({
        hasMesh: v.base.hasMeshLayer,
        tilted: v.isTiltedOrRotated,
        showRendered: v.base.showRendered3d,
        pitchDeg: v.angles3d.pitchDeg,
        hasRenderedUrl: Boolean(v.base.renderedMapUrl),
        hasVector: v.vectorFloorplan !== null,
        hidesCells: layerHidesCells(activeLayer, scope.level),
    });
    const heights = useHeights(v.base.rawSvgUrl, v.vectorFloorplan?.heightsReach);
    const onPlayerFloor = activeLayer.id === playerLayer.id;
    const { yRange } = activeLayer;
    /* a picked floor is shaded around its own ground, found once per file and floor */
    const floorHeight = useMemo(
        () => (onPlayerFloor || !heights ? null : medianHeightWithin(heights, yRange)),
        [onPlayerFloor, heights, yRange],
    );
    const reference = shadingReference({ playerY: p.yCoord, onPlayerFloor, floorHeight });
    return {
        kind,
        cellView: cellViewFor(activeLayer, p.gameState, scope.level),
        shading: groundShading(v.vectorFloorplan, heights, reference),
    };
}
