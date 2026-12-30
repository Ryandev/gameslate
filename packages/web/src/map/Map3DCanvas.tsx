import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CellView, MapLayer, MapNotDrawn } from '@mabelguide/sdk';
import type { Camera3DAngles } from './map-projection.js';
import { meshDrawn, meshDrawnKey, type ParsedMeshData } from './mesh-gl.js';
import { keepLoadingMesh } from './mesh-load.js';
import { keepDrawn } from './mesh-redraw.js';
import { lossCounter, whenContextLost } from './mesh-context.js';
import {
    clearMesh,
    createMeshGl,
    findDrawFault,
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
    /** the device can't draw the mesh (MAP-587), and what it refused */
    onNoGraphics?: (why: MapNotDrawn) => void;
}

/**
 * A floor's mesh, drawn. A tablet takes a page's graphics context back (asleep, in the background,
 * short of memory) and the canvas then stays empty: a new canvas is made for it (MAP-587), but not
 * for ever where each is taken back too.
 */
export function Map3DCanvas(props: Props) {
    const [canvasNo, setCanvasNo] = useState(0);
    const [tooManyLost] = useState(lossCounter);
    const onLost = () => {
        if (tooManyLost()) props.onNoGraphics?.('contexts-lost');
        else setCanvasNo(n => n + 1);
    };
    return <MeshCanvas key={canvasNo} {...props} onLost={onLost} />;
}

/** The canvas's graphics, made with it and let go with it, and its frame kept drawn (MAP-599). What
 * it gives back draws once more on the next frame. */
function useCanvasGl({
    canvasRef,
    glRef,
    drawRef,
    onNoGraphicsRef,
    onLostRef,
}: {
    canvasRef: RefObject<HTMLCanvasElement | null>;
    glRef: RefObject<MeshGl | null>;
    drawRef: RefObject<() => void>;
    onNoGraphicsRef: RefObject<Props['onNoGraphics']>;
    onLostRef: RefObject<() => void>;
}) {
    const redrawRef = useRef<() => void>(() => undefined);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const st = createMeshGl(canvas);
        if ('refused' in st) {
            onNoGraphicsRef.current?.(st.refused);
            return;
        }
        glRef.current = st;
        const redraw = keepDrawn(canvas, () => drawRef.current());
        redrawRef.current = redraw.soon;
        const stopWatching = whenContextLost(canvas, () => onLostRef.current());
        return () => {
            stopWatching();
            redraw.stop();
            deleteMeshGl(st);
            glRef.current = null;
        };
    }, [canvasRef, glRef, onNoGraphicsRef, onLostRef, drawRef]);
    return redrawRef;
}

function MeshCanvas({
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
    onNoGraphics,
    onLost,
}: Props & { onLost: () => void }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const glRef = useRef<MeshGl | null>(null);
    /* Read by the loader and redraw effects without re-running them for every new prop object. */
    const viewRef = useLatest({ layer, vbW, vbH, angles, pivotY, lifted });
    /* The parent passes a new callback each render; reloading the mesh for that would be wasteful. */
    const onCenterYLoadedRef = useLatest(onCenterYLoaded);
    const onNoGraphicsRef = useLatest(onNoGraphics);
    const onLostRef = useLatest(onLost);

    /* the loaded mesh whole, and which of its triangles are uploaded now (MAP-96) */
    const loadedRef = useRef<{ data: ParsedMeshData; drawnKey: string } | null>(null);
    const cellViewRef = useLatest(cellView);

    const drawRef = useLatest(() => {
        const st = glRef.current;
        const canvas = canvasRef.current;
        if (st && canvas) drawMesh(st, canvas, viewRef.current);
    });

    const redrawRef = useCanvasGl({ canvasRef, glRef, drawRef, onNoGraphicsRef, onLostRef });

    useEffect(() => {
        /* Never draw the previous layer's buffers under this layer's affine (also covers load failure) */
        if (glRef.current) {
            loadedRef.current = null;
            clearMesh(glRef.current);
            drawRef.current();
        }
        const loaded = (data: ParsedMeshData) => {
            if (!glRef.current) return;
            loadedRef.current = { data, drawnKey: meshDrawnKey(data, cellViewRef.current) };
            const drawn = meshDrawn(data, cellViewRef.current);
            const refused = findDrawFault(glRef.current, () => {
                if (glRef.current) uploadMesh(glRef.current, drawn, `${gameId}:${layer.id}`);
                onCenterYLoadedRef.current?.(data.centerY);
                drawRef.current();
            });
            if (refused) onNoGraphicsRef.current?.(refused);
            else redrawRef.current();
        };
        return keepLoadingMesh({ gameId, layerId: layer.id, assetRev, imageExt }, { loaded });
    }, [
        gameId,
        layer.id,
        assetRev,
        imageExt,
        drawRef,
        onCenterYLoadedRef,
        cellViewRef,
        onNoGraphicsRef,
        redrawRef,
    ]);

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
