import { useState } from 'react';
import type { CellView } from '@mabelguide/sdk';
import type { ParsedVectorFloorplan, VectorShape } from './floorplan.js';
import type { BaseMapKind } from './base-map-kind.js';
import { planLines } from './plan-lines.js';
import { VectorShapeEl } from './MapVectorShapes.js';
import { HeightShadedGround } from './HeightShadedGround.js';
import type { GroundShading } from './height-shade.js';
import { device } from './heights-speed.js';
import { HYBRID_EDGE_PX, HYBRID_LINE_MAX_PX, HYBRID_LINE_PX } from './hybrid-look.js';

/*
 * Hybrid (MAP-213): the picture with the Outline's lines over it, drawn by the app from the plan
 * it already has. Lines only: no fills, no height shading. A light line over a thin dark edge, so
 * it reads on bright and on dark ground; both widths are screen pixels (`non-scaling-stroke`), so
 * a line is as thick at any zoom.
 */
export { HYBRID_EDGE_PX, HYBRID_LINE_MAX_PX, HYBRID_LINE_PX };
const LINE_INK = 'var(--hybrid-line, #f4f7fb)';
const EDGE_INK = 'var(--hybrid-edge, rgba(8, 12, 20, 0.85))';

/** The pictures the lines go over: a render, a render cut to its cells, a flat mesh (Doom's counts). */
export const linesOverKind = (kind: BaseMapKind): boolean =>
    kind === 'rendered' || kind === 'rendered-cells' || kind === 'mesh' || kind === 'sheet';

/** The kind with no picture, where the lines stand alone: the plan under its fills is not shown. */
export const linesAlone = (kind: BaseMapKind): boolean => kind === 'vector';

/**
 * The plan's stroked shapes of the cells the Outline draws whole (MAP-19): a cell it keeps back,
 * as fog or not at all, has no line here either.
 */
export const hybridLines = planLines;

/* the plan's own width of a stroke, the one a line without a width of its own has */
const PLAN_STROKE_PX = 1.2;

/** A line's width on screen: its own relative to the plan's usual, never heavier than the cap (MAP-242). */
export function lineWidthPx(s: VectorShape): number {
    const own = Number(s.attrs.strokeWidth ?? PLAN_STROKE_PX) / PLAN_STROKE_PX;
    return Math.min(
        HYBRID_LINE_MAX_PX,
        Number.isFinite(own) && own > 0 ? own * HYBRID_LINE_PX : HYBRID_LINE_PX,
    );
}

/* the shape as one line over the picture: its geometry and its own strength (opacity, stroke
 * opacity, width relative to the plan's usual), no fill, ink and edge of ours (MAP-241); an edge
 * is the line's width and the edge's margin on both sides */
function inked(s: VectorShape, ink: string, extraPx: number): VectorShape {
    const width = lineWidthPx(s) + extraPx;
    return {
        ...s,
        attrs: { ...s.attrs, strokeWidth: String(width), vectorEffect: 'non-scaling-stroke' },
        paint: { fill: 'none', stroke: ink },
    };
}

export function HybridLines(props: {
    plan: ParsedVectorFloorplan;
    cellView: CellView;
    vbW: number;
    vbH: number;
    /** false where the card draws the near walls from the heights instead of the `walls` strokes (MAP-244) */
    walls?: boolean;
}) {
    const lines = hybridLines(props.plan, props.cellView, props.walls ?? true);
    if (lines.length === 0) return null;
    /* every edge before any line, so one line's edge never cuts across another's */
    return (
        <svg
            className="map-vector-svg map-hybrid-lines"
            viewBox={`0 0 ${props.vbW} ${props.vbH}`}
            preserveAspectRatio="none"
            aria-hidden="true"
        >
            <g className="map-hybrid-edge" strokeLinecap="round" strokeLinejoin="round">
                {lines.map((s, i) => (
                    <VectorShapeEl
                        key={i}
                        shape={inked(s, EDGE_INK, HYBRID_EDGE_PX - HYBRID_LINE_PX)}
                        unexplored={false}
                    />
                ))}
            </g>
            <g className="map-hybrid-line" strokeLinecap="round" strokeLinejoin="round">
                {lines.map((s, i) => (
                    <VectorShapeEl key={i} shape={inked(s, LINE_INK, 0)} unexplored={false} />
                ))}
            </g>
        </svg>
    );
}

/**
 * Hybrid's lines (MAP-213): the plan's strokes, and its walls as the Outline draws them. Where the
 * card draws the walls from the heights, only the ones near the player's height, it draws them
 * here too, and the plan's `walls` strokes are left out; where the Outline draws the SVG, so does
 * Hybrid (MAP-244, MAP-245).
 */
export function HybridOverlay(props: {
    plan: ParsedVectorFloorplan;
    cellView: CellView;
    shading: GroundShading | null;
    vbW: number;
    vbH: number;
}) {
    const [cannot, setCannot] = useState(device.tooSlow);
    const onCard = props.shading !== null && !cannot;
    return (
        <>
            <HybridLines
                plan={props.plan}
                cellView={props.cellView}
                vbW={props.vbW}
                vbH={props.vbH}
                walls={!onCard}
            />
            {props.shading !== null && onCard ? (
                <HeightShadedGround
                    shading={props.shading}
                    vbW={props.vbW}
                    vbH={props.vbH}
                    hybrid
                    onUnavailable={() => setCannot(true)}
                />
            ) : null}
        </>
    );
}
