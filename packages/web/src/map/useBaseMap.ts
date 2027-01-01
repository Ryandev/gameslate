import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    cellViewFor,
    layerHidesCells,
    type CellView,
    type MapLayer,
    type MapNotDrawn,
} from '@mabelguide/sdk';
import type { CloseUpFeed } from './useCloseUp.js';
import { useHeights } from '../hooks/useHeights.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import { baseMapKind } from './base-map-kind.js';
import { hybridLinesOn, meshLifted } from './map-mode.js';
import { usePictureUrl } from './usePictureUrl.js';
import { findFlatSheet, type FlatSheet } from './flat-sheet.js';
import { postMapNotDrawn } from '../connection/page-problems.js';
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

/** The floor's mesh file, told apart from every other game's, floor's and build's. */
const meshKeyOf = (p: MapPartProps['p'], layer: MapLayer): string =>
    `${p.gameId}:${layer.id}:${p.localAssetsRev ?? ''}:${p.localImageExt}`;

type MeshRead = { cells: boolean; sheet: FlatSheet | null } | { problem: MeshProblem };

/**
 * The layer's local mesh as read so far (null: not yet, or not wanted): whether it names cells
 * (GS3D version 3, MAP-97) and is a flat picture (MAP-598), or why it isn't here. The read is the one Map3DCanvas then reuses.
 */
function useMeshRead(p: MapPartProps['p'], layer: MapLayer, wanted: boolean): MeshRead | null {
    const { gameId, localAssetsRev: rev = '', localImageExt: ext } = p;
    const [read, setRead] = useState<{ key: string; is: MeshRead } | null>(null);
    const key = meshKeyOf(p, layer);
    useEffect(() => {
        if (!wanted || !gameId) return;
        return keepLoadingMesh(
            { gameId, layerId: layer.id, assetRev: rev, imageExt: ext },
            {
                loaded: data => {
                    /* a camera's floor isn't laid flat by a matrix, and is never tilted (MAP-547) */
                    const sheet = layer.camera ? null : findFlatSheet(data);
                    setRead({ key, is: { cells: data.triangleCells !== null, sheet } });
                },
                problem: problem => setRead({ key, is: { problem } }),
            },
        );
    }, [wanted, gameId, layer.id, layer.camera, rev, ext, key]);
    return wanted && read?.key === key ? read.is : null;
}

/** What the mesh as read says of the floor's height; null while it says nothing. */
function heightRead(read: MeshRead | null, hasPainted: boolean): boolean | null {
    if (read && 'sheet' in read) return read.sheet === null;
    /* a painted floor's mesh is read only once it is tilted: until then it is taken to have height */
    return hasPainted ? true : null;
}

/**
 * Whether the floor shown can be tilted: it has a mesh, and one with height (MAP-647). Until the mesh
 * is read it is what the game's floor before was, and not for its first, so the button never comes only to go.
 */
function useTilts(gameId: string | null | undefined, hasMesh: boolean, known: boolean | null) {
    const last = useRef<{ gameId: typeof gameId; tilts: boolean } | null>(null);
    if (!hasMesh) return false;
    if (known !== null) last.current = { gameId, tilts: known };
    return last.current?.gameId === gameId && (last.current?.tilts ?? false);
}

/** Whether the mesh is the picture this view shows: tilted, or Render with no picture of its own. */
const meshIsPicture = (v: MapPartProps['v']): boolean =>
    v.base.hasMeshLayer &&
    (v.isTiltedOrRotated || (v.base.showRendered3d && !v.base.renderedMapUrl));

/* what one floor's picture was refused for; every other reason is the device's, whatever the floor */
const isOnePictures = (why: MapNotDrawn): boolean => why === 'upload-refused' || why === 'gl-error';

/** Whether 3D graphics are out for the floor shown: a refused picture is out for its own mesh alone (MAP-600). */
function useNoGraphics(meshKey: string) {
    const [deviceRefuses, setDeviceRefuses] = useState(false);
    const [refusedKey, setRefusedKey] = useState<string | null>(null);
    return {
        noGraphics: deviceRefuses || refusedKey === meshKey,
        onNoGraphics: useCallback(
            (why: MapNotDrawn) => {
                postMapNotDrawn(why);
                if (isOnePictures(why)) setRefusedKey(meshKey);
                else setDeviceRefuses(true);
            },
            [meshKey],
        ),
        retry: () => {
            setDeviceRefuses(false);
            setRefusedKey(null);
        },
    };
}

/** The floor's mesh for `useBaseMap`: what was read of it, and what the Map says when it can't draw. */
function useFloorMesh(p: MapPartProps['p'], v: MapPartProps['v'], layer: MapLayer, hides: boolean) {
    const isPicture = meshIsPicture(v);
    const { hasMeshLayer, renderedMapUrl } = v.base;
    /* in Outline too where nothing is painted: only the mesh says whether the floor tilts */
    const wanted = hides || isPicture || !renderedMapUrl;
    const read = useMeshRead(p, layer, hasMeshLayer && wanted);
    const tilts = useTilts(p.gameId, hasMeshLayer, heightRead(read, Boolean(renderedMapUrl)));
    const { noGraphics, onNoGraphics, retry } = useNoGraphics(meshKeyOf(p, layer));
    const sheet = read && 'sheet' in read ? read.sheet : null;
    const readProblem = read && 'problem' in read ? read.problem : null;
    const problem = ((): PictureProblem | null => {
        if (!isPicture) return null;
        /* nothing is said of the device until the sheet is read: it may be one, which needs no 3D (#1165) */
        if (read === null) return null;
        if (readProblem) return { text: PICTURE_TEXT[readProblem], retry: null };
        return noGraphics && !sheet ? { text: NO_GRAPHICS_TEXT, retry } : null;
    })();
    return {
        /* a flat sheet needs no 3D graphics, so a device that has none draws it all the same */
        hasMesh: hasMeshLayer && (!noGraphics || sheet !== null),
        tilts,
        sheet,
        /* not read yet: no 3D canvas is made for what may turn out to be a flat sheet */
        pending: isPicture && read === null,
        /* nor for one that couldn't be read; apart from `pending`, which holds the floor before it */
        unread: isPicture && readProblem !== null,
        cells: read && 'cells' in read && hides ? read.cells : null,
        problem,
        onNoGraphics,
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
    const kindRead = baseMapKind({
        hasMesh: mesh.hasMesh,
        tilted: v.isTiltedOrRotated,
        showRendered: v.base.showRendered3d,
        pitchDeg: v.angles3d.pitchDeg,
        hasRenderedUrl: Boolean(v.base.renderedMapUrl),
        hasVector: v.vectorFloorplan !== null,
        hidesCells,
        hasCloseUp: activeLayer.closeUp !== undefined,
        meshCells: mesh.cells,
    });
    const kind = kindRead === 'mesh' && mesh.sheet ? 'sheet' : kindRead;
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
        sheet: mesh.sheet,
        tilts: mesh.tilts,
        meshPending: mesh.pending,
        meshUnread: mesh.unread,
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
    const { pictureProblem: _said, tilts: _tilts, ...drawn } = shown;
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
        closeUp: closeUpFeed(p, v, shown.cellView),
    };
}

const NO_BUILT: ReadonlySet<string> = new Set();

/* the plan drops by this key, and two games' floors can share an id (lead's note on #1199) */
export function closeUpFloorKey(gameId: string | null | undefined, layerId: string): string {
    return `${gameId ?? ''}:${layerId}`;
}

/** MAP-614: what the floor's close pictures need from the Map (none for a layer without them). */
function closeUpFeed(
    p: MapPartProps['p'],
    v: MapPartProps['v'],
    cellView: CellView,
): CloseUpFeed | undefined {
    const { layer } = v.view3d;
    if (!layer.closeUp) return undefined;
    const rev = p.localAssetsRev ? `?r=${p.localAssetsRev}` : '';
    return {
        camera: v.camera,
        floorKey: closeUpFloorKey(p.gameId, layer.id),
        closeUp: layer.closeUp,
        cellView,
        mode: v.base.mode,
        tilted: v.isTiltedOrRotated,
        built: p.localMapLayers ?? NO_BUILT,
        /* a try that failed has an address of its own: an `<img>` that failed stays failed under its own */
        urlOf: (imageId, tries) =>
            `/local-assets/${p.gameId ?? ''}/maps/${imageId}.${p.localImageExt}${rev}${
                tries > 0 ? `${rev ? '&' : '?'}again=${tries}` : ''
            }`,
    };
}
