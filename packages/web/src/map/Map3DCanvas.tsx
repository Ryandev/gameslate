import { useEffect, useRef } from 'react';
import type { MapLayer } from '@gameslate/sdk';
import type { Camera3DAngles } from './map-projection.js';
import { loadMeshAndAtlas } from './mesh-gl.js';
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
    onCenterYLoaded,
}: Props) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const glRef = useRef<MeshGl | null>(null);
    /* Read by the loader and redraw effects without re-running them for every new prop object. */
    const viewRef = useLatest({ layer, vbW, vbH, angles, pivotY });
    /* The parent passes a new callback each render; reloading the mesh for that would be wasteful. */
    const onCenterYLoadedRef = useLatest(onCenterYLoaded);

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
            clearMesh(glRef.current);
            drawRef.current();
        }
        void (async () => {
            const data = await loadMeshAndAtlas(gameId, layer.id, assetRev, imageExt);
            if (cancelled || !data || !glRef.current) return;
            uploadMesh(glRef.current, data, `${gameId}:${layer.id}`);
            onCenterYLoadedRef.current?.(data.centerY);
            drawRef.current();
        })();
        return () => {
            cancelled = true;
        };
    }, [gameId, layer.id, assetRev, imageExt, drawRef, onCenterYLoadedRef]);

    useEffect(() => {
        drawRef.current();
    }, [angles.yawDeg, angles.pitchDeg, pivotY, vbW, vbH, layer, drawRef]);

    return <canvas ref={canvasRef} className="map-webgl-canvas" />;
}
