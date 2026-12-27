import debug from 'debug';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cellViewFor, layerHidesCells, type MapLayer } from '@gameslate/sdk';
import { useHeights } from '../hooks/useHeights.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { baseMapKind } from './base-map-kind.js';
import { hybridLinesOn, meshLifted } from './map-mode.js';
import { loadMeshAndAtlas } from './mesh-gl.js';
import {
    groundShading,
    medianHeightWithin,
    shadingReference,
    shownCells,
    stableCells,
} from './height-shade.js';
import type { MapPartProps } from './MapPanelParts.js';
import type { BaseMapProps } from './MapLayers.js';

const log = debug('gameslate:map');

/**
 * Whether the layer's local mesh names cells (GS3D version 3), once read; null before, and while
 * the layer hides none or has no mesh (MAP-97). The read is the one Map3DCanvas then reuses.
 */
function useMeshCells(p: MapPartProps['p'], layer: MapLayer, wanted: boolean): boolean | null {
    const { gameId, localAssetsRev: rev = '', localImageExt: ext } = p;
    const [read, setRead] = useState<{ key: string; cells: boolean } | null>(null);
    const key = `${gameId}:${layer.id}:${rev}:${ext}`;
    useEffect(() => {
        if (!wanted || !gameId) return;
        let cancelled = false;
        /* an unreadable mesh is logged, as Map3DCanvas's own read fails; the vector plan draws */
        loadMeshAndAtlas(gameId, layer.id, rev, ext)
            .then(data => {
                if (!cancelled && data) setRead({ key, cells: data.triangleCells !== null });
            })
            .catch((e: unknown) => log('mesh unreadable for %s: %O', layer.id, e));
        return () => {
            cancelled = true;
        };
    }, [wanted, gameId, layer.id, rev, ext, key]);
    return wanted && read?.key === key ? read.cells : null;
}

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
    const hidesCells = layerHidesCells(activeLayer, scope.level);
    const meshCells = useMeshCells(p, activeLayer, hidesCells && v.base.hasMeshLayer);
    const kind = baseMapKind({
        hasMesh: v.base.hasMeshLayer,
        tilted: v.isTiltedOrRotated,
        showRendered: v.base.showRendered3d,
        pitchDeg: v.angles3d.pitchDeg,
        hasRenderedUrl: Boolean(v.base.renderedMapUrl),
        hasVector: v.vectorFloorplan !== null,
        hidesCells,
        meshCells,
    });
    const heights = useHeights(v.base.rawSvgUrl, v.vectorFloorplan?.heightsReach);
    const onPlayerFloor = activeLayer.id === playerLayer.id;
    const { yRange } = activeLayer;
    /* one view while its inputs stand, so Map3DCanvas's effect on it doesn't run on every poll */
    const cellView = useMemo(
        () => cellViewFor(activeLayer, p.gameState, scope.level),
        [activeLayer, p.gameState, scope.level],
    );
    /* the heights' cells drawn: the same bytes while no room opens, so a poll sends the card
     * nothing (MAP-67, MAP-114) */
    const lastShown = useRef<Uint8Array | null>(null);
    const shown = stableCells(lastShown.current, heights ? shownCells(heights, cellView) : null);
    lastShown.current = shown;
    /* a picked floor is shaded around its own shown ground, found once per file, floor and rooms */
    const floorHeight = useMemo(
        () => (onPlayerFloor || !heights ? null : medianHeightWithin(heights, yRange, shown)),
        [onPlayerFloor, heights, yRange, shown],
    );
    const reference = shadingReference({ playerY: p.yCoord, onPlayerFloor, floorHeight });
    return {
        kind,
        hybridLines: hybridLinesOn(v.base.mode, v.isTiltedOrRotated),
        lifted: meshLifted(v.base),
        cellView,
        shading: groundShading(v.vectorFloorplan, heights, reference, shown),
    };
}

/** What the base map draws for the shown floor: `useBaseMap`'s answer and the view's own. */
export function baseMapProps(
    p: MapPartProps['p'],
    v: MapPartProps['v'],
    shown: ReturnType<typeof useBaseMap>,
): BaseMapProps {
    return {
        ...shown,
        view: v.view3d,
        gameId: p.gameId,
        assetRev: p.localAssetsRev ?? '',
        imageExt: p.localImageExt,
        tilted: v.isTiltedOrRotated,
        renderedUrl: v.base.renderedMapUrl,
        rawSvgUrl: v.base.rawSvgUrl,
        plan: v.vectorFloorplan,
        planPending: !v.floorplanSettled,
        onCenterYLoaded: v.setMeshCenterY,
    };
}
