import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLatest } from '../hooks/useLatest.js';
import type { GroundShading } from './height-shade.js';
import {
    createHeightsGl,
    deleteHeightsGl,
    drawHeights,
    uploadHeights,
    type HeightsGl,
} from './heights-gl.js';

/*
 * The ground of a plan with heights, drawn by height relative to the player (MAP-65 to MAP-69),
 * under the plan's other shapes. Geometry goes to the card once per drawing; a new height only
 * redraws (MAP-67). A device with no WebGL2 says so (`onUnavailable`) and the plan draws its own
 * ground and walls from the SVG (MAP-72).
 */
export function HeightShadedGround({
    shading,
    vbW,
    vbH,
    rotate,
    onUnavailable,
}: {
    shading: GroundShading;
    vbW: number;
    vbH: number;
    rotate?: string;
    onUnavailable: () => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const glRef = useRef<HeightsGl | null>(null);
    const latest = useLatest({ shading, vbW, vbH, onUnavailable });
    const draw = useLatest(() => {
        const st = glRef.current;
        const canvas = canvasRef.current;
        const { shading: s, vbW: w, vbH: h } = latest.current;
        if (st && canvas) drawHeights(st, canvas, { you: s.you, reach: s.reach, vbW: w, vbH: h });
    });

    useEffect(() => {
        const canvas = canvasRef.current;
        const st = canvas ? createHeightsGl(canvas) : null;
        if (!st) {
            latest.current.onUnavailable();
            return;
        }
        glRef.current = st;
        /* a lost context leaves no ground: the SVG draws it again (MAP-72) */
        const lost = (event: Event) => {
            event.preventDefault();
            latest.current.onUnavailable();
        };
        canvas?.addEventListener('webglcontextlost', lost);
        /* a resize (zoom) is a redraw at the new size, at most once a frame (MAP-67) */
        let frame: number | null = null;
        const resized =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => {
                      if (frame !== null) return;
                      frame = requestAnimationFrame(() => {
                          frame = null;
                          draw.current();
                      });
                  });
        if (canvas) resized?.observe(canvas);
        return () => {
            resized?.disconnect();
            if (frame !== null) cancelAnimationFrame(frame);
            canvas?.removeEventListener('webglcontextlost', lost);
            deleteHeightsGl(st);
            glRef.current = null;
        };
    }, [latest, draw]);

    /* the geometry, once per drawing's heights */
    const { heights } = shading;
    useEffect(() => {
        if (!glRef.current) return;
        uploadHeights(glRef.current, heights);
        draw.current();
    }, [heights, draw]);

    /* a new height, reach or size: a redraw and nothing sent */
    useEffect(() => {
        draw.current();
    }, [shading.you, shading.reach, vbW, vbH, draw]);

    return (
        <canvas
            ref={canvasRef}
            className="map-heights-canvas"
            data-testid="map-heights-canvas"
            style={rotate ? { transform: rotate } : undefined}
        />
    );
}

/**
 * The canvas that draws the shaded ground, or null when the plan is drawn from its SVG alone: no
 * shading, or a device that can't (MAP-72). While it is drawn, the SVG leaves out the ground and
 * walls (MAP-71) and is positioned over it.
 */
export function useShadedGround(
    shading: GroundShading | null,
    view: { vbW: number; vbH: number },
    rotate: string | undefined,
): ReactNode {
    const [cannot, setCannot] = useState(false);
    if (shading === null || cannot) return null;
    return (
        <HeightShadedGround
            shading={shading}
            vbW={view.vbW}
            vbH={view.vbH}
            rotate={rotate}
            onUnavailable={() => setCannot(true)}
        />
    );
}
