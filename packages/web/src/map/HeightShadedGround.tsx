import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { HeightsData } from '@mabelguide/sdk';
import { useLatest } from '../hooks/useLatest.js';
import { easedHeight, type GroundShading } from './height-shade.js';
import { canvasSizeFor, partToDraw, type PartDrawn } from './heights-part.js';
import { device, isTimed, isTooSlow, newDrawSpeed, type DrawSpeed } from './heights-speed.js';
import {
    createHeightsGl,
    deleteHeightsGl,
    drawHeights,
    finishDrawing,
    uploadHeights,
    uploadShownCells,
    type HeightsGl,
} from './heights-gl.js';

/*
 * The ground of a plan with heights, drawn by height relative to the player (MAP-65 to MAP-69),
 * under the plan's other shapes. Geometry goes to the card once per drawing; a new height only
 * redraws (MAP-67), eased as the player's marker is (MAP-90), and only what the stage shows is
 * drawn (MAP-91). A device with no WebGL2, or too slow at it (MAP-92), says so (`onUnavailable`) and the plan draws its own
 * ground and walls from the SVG (MAP-72).
 */
export function HeightShadedGround({
    shading,
    vbW,
    vbH,
    rotate,
    hybrid,
    onUnavailable,
}: {
    shading: GroundShading;
    vbW: number;
    vbH: number;
    rotate?: string;
    /** Hybrid: the near walls alone, as lines over the picture (MAP-244) */
    hybrid?: boolean;
    onUnavailable: () => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const latest = useLatest({ shading, vbW, vbH, rotate, hybrid, onUnavailable });

    useEffect(() => {
        const canvas = canvasRef.current;
        const st = canvas ? createHeightsGl(canvas) : null;
        if (!canvas || !st) {
            latest.current.onUnavailable();
            return;
        }
        /* a lost context leaves no ground: the SVG draws it again (MAP-72) */
        const lost = (event: Event) => {
            event.preventDefault();
            latest.current.onUnavailable();
        };
        canvas.addEventListener('webglcontextlost', lost);
        const drawn: Drawn = {
            heights: null,
            shown: null,
            you: null,
            reach: null,
            part: null,
            dpr: null,
            speed: newDrawSpeed(),
        };
        let frame = 0;
        const tick = () => {
            const result = drawFrame(st, canvas, drawn, latest.current);
            if (result !== 'ok') {
                /* a card that can't draw the cells is no slower: only this map falls back */
                if (result === 'too-slow') device.tooSlow = true;
                latest.current.onUnavailable();
                return;
            }
            frame = requestAnimationFrame(tick);
        };
        tick();
        return () => {
            cancelAnimationFrame(frame);
            canvas.removeEventListener('webglcontextlost', lost);
            deleteHeightsGl(st);
        };
    }, [latest]);

    return (
        <canvas ref={canvasRef} className="map-heights-canvas" data-testid="map-heights-canvas" />
    );
}

/** What the canvas shows: null before the first frame. */
interface Drawn {
    heights: HeightsData | null;
    /* the cells the card was last told are drawn (MAP-114) */
    shown: Uint8Array | null;
    you: number | null;
    reach: number | null;
    part: PartDrawn | null;
    /* the pixel density it was drawn at (MAP-102) */
    dpr: number | null;
    speed: DrawSpeed;
}

/* the map's own box, and the stage it is seen through; a turned map is drawn whole */
function partNow(canvas: HTMLCanvasElement, drawn: Drawn, v: GroundView): PartDrawn {
    const map = canvas.parentElement;
    const stage = v.rotate ? null : canvas.closest('.map-stage');
    return partToDraw({
        map: map?.getBoundingClientRect() ?? canvas.getBoundingClientRect(),
        stage: stage?.getBoundingClientRect() ?? null,
        vb: { w: v.vbW, h: v.vbH },
        drawn: drawn.part,
    });
}

interface GroundView {
    shading: GroundShading;
    vbW: number;
    vbH: number;
    rotate: string | undefined;
    hybrid: boolean | undefined;
}

/* the canvas over its part of the map, in shares of it, so it keeps its place as the map moves */
function placeCanvas(canvas: HTMLCanvasElement, { part }: PartDrawn, v: GroundView): void {
    const share = (n: number, of: number) => `${(100 * n) / of}%`;
    canvas.style.left = share(part.x, v.vbW);
    canvas.style.top = share(part.y, v.vbH);
    canvas.style.width = share(part.w, v.vbW);
    canvas.style.height = share(part.h, v.vbH);
}

/* What the card still lacks: another drawing's geometry, and the mask when the rooms shown are not
 * the ones it was told, a byte a corner and never the geometry (MAP-67, MAP-114). False when it
 * can't draw this file. */
function sendToCard(
    st: HeightsGl,
    now: { heights: HeightsData; shown: Uint8Array | null },
    drawn: Drawn,
): boolean {
    const fresh = now.heights !== drawn.heights;
    if (fresh && !uploadHeights(st, now.heights)) return false;
    if (now.shown && (fresh || now.shown !== drawn.shown))
        uploadShownCells(st, now.heights, now.shown);
    return true;
}

/* One frame: the geometry only for another drawing's heights, and a redraw only when the height,
 * the reach, the part of the map shown or the pixel density has changed (MAP-67, MAP-102) */
function drawFrame(
    st: HeightsGl,
    canvas: HTMLCanvasElement,
    drawn: Drawn,
    v: GroundView,
): 'ok' | 'too-slow' | 'unavailable' {
    const { heights, reach } = v.shading;
    const fresh = heights !== drawn.heights;
    const you = easedHeight(fresh ? null : drawn.you, v.shading.you, reach);
    const part = partNow(canvas, drawn, v);
    canvas.style.transform = v.rotate ?? '';
    const dpr = window.devicePixelRatio || 1;
    const shown = v.shading.shown ?? null;
    const unchanged =
        you === drawn.you &&
        reach === drawn.reach &&
        part === drawn.part &&
        dpr === drawn.dpr &&
        shown === drawn.shown;
    if (!fresh && unchanged) return 'ok';
    if (!sendToCard(st, { heights, shown }, drawn)) return 'unavailable';
    if (part !== drawn.part) placeCanvas(canvas, part, v);
    const size = canvasSizeFor(part.part, part.scale, dpr);
    const pixels = size.pxW * size.pxH;
    const startedAt = performance.now();
    drawHeights(st, canvas, { you, reach, part: part.part, ...size, hybrid: v.hybrid });
    Object.assign(drawn, { heights, shown, you, reach, part, dpr });
    if (!isTimed(drawn.speed, pixels)) return 'ok';
    finishDrawing(st);
    return isTooSlow(drawn.speed, pixels, performance.now() - startedAt) ? 'too-slow' : 'ok';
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
    const [cannot, setCannot] = useState(device.tooSlow);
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
