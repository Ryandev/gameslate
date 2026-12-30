import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cellViewFor, layerHidesCells, type MapLayer } from '@mabelguide/sdk';
import { useHeights } from '../hooks/useHeights.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { baseMapKind } from './base-map-kind.js';
import { hybridLinesOn, meshLifted } from './map-mode.js';
import { usePictureUrl } from './usePictureUrl.js';
import { keepLoadingMesh, type MeshProblem } from './mesh-load.js';
import {
    groundShading,
    medianHeightWithin,
    shadingReference,
    shownCells,
    stableCells,
} from './height-shade.js';
import type { MapPartProps } from './MapPanelParts.js';
import type { BaseMapProps } from './MapLayers.js';

/** Why the floor's picture isn't drawn, for the Map to say, and a Retry where trying may help. */
export type PictureProblem = { text: string; retry: (() => void) | null };

const PICTURE_TEXT: Record<MeshProblem, string> = {
    'not-loaded': 'This map’s picture couldn’t be loaded from the PC. Trying again.',
    unreadable: 'This map’s picture can’t be read: rebuild this game’s maps in the cog (⚙).',
};
const NO_DRAWING_TEXT = 'This map couldn’t be loaded from the PC.';
const NO_GRAPHICS_TEXT = 'This device can’t draw this map’s picture right now.';

type MeshRead = { cells: boolean } | { problem: MeshProblem };

/**
 * The layer's local mesh as read so far (null: not yet, or not wanted): whether it names cells
 * (GS3D version 3, MAP-97), or why it isn't here. The read is the one Map3DCanvas then reuses.
 */
function useMeshRead(p: MapPartProps['p'], layer: MapLayer, wanted: boolean): MeshRead | null {
    const { gameId, localAssetsRev: rev = '', localImageExt: ext } = p;
    const [read, setRead] = useState<{ key: string; is: MeshRead } | null>(null);
    const key = `${gameId}:${layer.id}:${rev}:${ext}`;
    useEffect(() => {
        if (!wanted || !gameId) return;
        return keepLoadingMesh(
            { gameId, layerId: layer.id, assetRev: rev, imageExt: ext },
            {
                loaded: data => setRead({ key, is: { cells: data.triangleCells !== null } }),
                problem: problem => setRead({ key, is: { problem } }),
            },
        );
    }, [wanted, gameId, layer.id, rev, ext, key]);
    return wanted && read?.key === key ? read.is : null;
}

/** Whether the mesh is the picture this view shows: tilted, or Render with no picture of its own. */
const meshIsPicture = (v: MapPartProps['v']): boolean =>
    v.base.hasMeshLayer &&
    (v.isTiltedOrRotated || (v.base.showRendered3d && !v.base.renderedMapUrl));

/** The floor's mesh for `useBaseMap`: what was read of it, and what the Map says when it can't draw. */
function useFloorMesh(p: MapPartProps['p'], v: MapPartProps['v'], layer: MapLayer, hides: boolean) {
    const isPicture = meshIsPicture(v);
    const read = useMeshRead(p, layer, v.base.hasMeshLayer && (hides || isPicture));
    const [noGraphics, setNoGraphics] = useState(false);
    const problem = ((): PictureProblem | null => {
        if (!isPicture) return null;
        if (noGraphics) return { text: NO_GRAPHICS_TEXT, retry: () => setNoGraphics(false) };
        return read && 'problem' in read ? { text: PICTURE_TEXT[read.problem], retry: null } : null;
    })();
    return {
        hasMesh: v.base.hasMeshLayer && !noGraphics,
        cells: read && 'cells' in read && hides ? read.cells : null,
        problem,
        onNoGraphics: useCallback(() => setNoGraphics(true), []),
    };
}

/** The floor's painted picture, while the view shows it flat, and what the Map says when it fails. */
function usePaintedPicture(v: MapPartProps['v']) {
    const { renderedMapUrl, showRendered3d } = v.base;
    const shown = showRendered3d && !v.isTiltedOrRotated && Boolean(renderedMapUrl);
    const picture = usePictureUrl(shown ? renderedMapUrl : null);
    const problem: PictureProblem | null = picture.failed
        ? { text: PICTURE_TEXT['not-loaded'], retry: null }
        : null;
    return { url: picture.url ?? renderedMapUrl, problem };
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
    const mesh = useFloorMesh(p, v, activeLayer, hidesCells);
    const kind = baseMapKind({
        hasMesh: mesh.hasMesh,
        tilted: v.isTiltedOrRotated,
        showRendered: v.base.showRendered3d,
        pitchDeg: v.angles3d.pitchDeg,
        hasRenderedUrl: Boolean(v.base.renderedMapUrl),
        hasVector: v.vectorFloorplan !== null,
        hidesCells,
        meshCells: mesh.cells,
    });
    const painted = usePaintedPicture(v);
    /* a floor hiding cells draws nothing without its plan */
    const noDrawing = kind === 'none' && v.floorplanSettled && v.vectorFloorplan === null;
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
        pictureProblem:
            mesh.problem ??
            painted.problem ??
            (noDrawing ? { text: NO_DRAWING_TEXT, retry: null } : null),
        renderedUrl: painted.url,
        onNoGraphics: mesh.onNoGraphics,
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
    const { pictureProblem: _said, ...drawn } = shown;
    return {
        ...drawn,
        view: v.view3d,
        gameId: p.gameId,
        assetRev: p.localAssetsRev ?? '',
        imageExt: p.localImageExt,
        tilted: v.isTiltedOrRotated,
        rawSvgUrl: v.base.rawSvgUrl,
        plan: v.vectorFloorplan,
        planPending: !v.floorplanSettled,
        onCenterYLoaded: v.setMeshCenterY,
    };
}
