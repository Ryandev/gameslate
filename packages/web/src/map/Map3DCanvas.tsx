import { useEffect, useRef } from 'react';
import type { CellView, MapLayer } from '@gameslate/sdk';
import type { Camera3DAngles } from './map-projection.js';
import { loadMeshAndAtlas, meshDrawn, meshDrawnKey, type ParsedMeshData } from './mesh-gl.js';
import {
    clearMesh,
    createMeshGl,
    deleteMeshGl,
    drawMesh,
    uploadMesh,
    type MeshGl,
} from './mesh-draw.js';
import { useLatest } from '../hooks/useLatest.js';

interface Props {
    gameId: string;
    /** Local-assets revision (changes on every re-extraction) */
    assetRev?: string;
    /** The atlas image format the extractor wrote */
    imageExt?: 'webp' | 'png';
    layer: MapLayer;
    vbW: number;
    vbH: number;
    angles: Camera3DAngles;
    pivotY: number;
    /** what the spoiler level draws of each cell; a mesh naming cells draws those it says (MAP-96) */
    cellView: CellView;
    /** lighter and sharp (MAP-216) */
    lifted?: boolean;
    onCenterYLoaded?: (centerY: number) => void;
}

export function Map3DCanvas({
    gameId,
    assetRev = '',
    imageExt = 'webp',
    layer,
    vbW,
    vbH,
    angles,
    pivotY,
    cellView,
    lifted = false,
    onCenterYLoaded,
}: Props) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const glRef = useRef<MeshGl | null>(null);
    /* Read by the loader and redraw effects without re-running them for every new prop object. */
    const viewRef = useLatest({ layer, vbW, vbH, angles, pivotY, lifted });
    /* The parent passes a new callback each render; reloading the mesh for that would be wasteful. */
    const onCenterYLoadedRef = useLatest(onCenterYLoaded);

    /* the loaded mesh whole, and which of its triangles are uploaded now (MAP-96) */
    const loadedRef = useRef<{ data: ParsedMeshData; drawnKey: string } | null>(null);
    const cellViewRef = useLatest(cellView);

    const drawRef = useLatest(() => {
        const st = glRef.current;
        const canvas = canvasRef.current;
        if (st && canvas) drawMesh(st, canvas, viewRef.current);
    });

    useEffect(() => {
        const canvas = canvasRef.current;
        const st = canvas ? createMeshGl(canvas) : null;
        if (!st) return;
        glRef.current = st;
        return () => {
            deleteMeshGl(st);
            glRef.current = null;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        /* Never draw the previous layer's buffers under this layer's affine (also covers load failure) */
        if (glRef.current) {
            loadedRef.current = null;
            clearMesh(glRef.current);
            drawRef.current();
        }
        void (async () => {
            const data = await loadMeshAndAtlas(gameId, layer.id, assetRev, imageExt);
            if (cancelled || !data || !glRef.current) return;
            loadedRef.current = { data, drawnKey: meshDrawnKey(data, cellViewRef.current) };
            uploadMesh(
                glRef.current,
                meshDrawn(data, cellViewRef.current),
                `${gameId}:${layer.id}`,
            );
            onCenterYLoadedRef.current?.(data.centerY);
            drawRef.current();
        })();
        return () => {
            cancelled = true;
        };
    }, [gameId, layer.id, assetRev, imageExt, drawRef, onCenterYLoadedRef, cellViewRef]);

    /* a cell explored (or the level changed) since the upload: upload the triangles now drawn */
    useEffect(() => {
        const loaded = loadedRef.current;
        if (!loaded || !glRef.current) return;
        const key = meshDrawnKey(loaded.data, cellView);
        if (key === loaded.drawnKey) return;
        loaded.drawnKey = key;
        uploadMesh(glRef.current, meshDrawn(loaded.data, cellView), `${gameId}:${layer.id}`);
        drawRef.current();
    }, [cellView, gameId, layer.id, drawRef]);

    useEffect(() => {
        drawRef.current();
    }, [angles.yawDeg, angles.pitchDeg, pivotY, vbW, vbH, layer, lifted, drawRef]);

    return <canvas ref={canvasRef} className="map-webgl-canvas" />;
}
