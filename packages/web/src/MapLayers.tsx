import { useId, type RefObject } from 'react';
import type { CellView, MapLandmark, MapTrail } from '@gameslate/sdk';
import {
    findContainingOrNearestPolygon,
    type ParsedPolygon,
    type ParsedVectorFloorplan,
    type VectorShape,
} from './floorplan.js';
import { Map3DCanvas } from './Map3DCanvas.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

/*
 * The map viewport's layers, bottom to top: the base map (3D mesh, rendered image, vector
 * floorplan or plain SVG), the overlay (elevation stems, nudge highlight, walked trail and route,
 * which the animation loop draws into), and the numbered route badges.
 */

/* A room covering more of the map than this is too big to be a useful nudge highlight. */
const MAX_HIGHLIGHT_ROOM_FRACTION = 0.28;

export type NudgeHighlight =
    | { kind: 'polygon'; pointsAttr: string; pts: Array<[number, number]> }
    | { kind: 'zone'; u: number; v: number };

const worldPoint = (w: [number, number, number]) => ({ x: w[0], y: w[1], z: w[2], headingDeg: 0 });

/**
 * Where a nudge points: the single room holding its target (flat map, small enough room), else a
 * ring around the target. Never the whole map.
 */
export function nudgeHighlightFor(
    trail: MapTrail | null,
    view: MapView3D,
    rooms: readonly ParsedPolygon[],
    tilted: boolean,
): NudgeHighlight | null {
    const dest = trail?.nudgeOnly ? trail.waypoints.at(-1) : undefined;
    if (!dest) return null;
    const uv = projectWorldToMap3D(view, worldPoint(dest.world));
    const poly =
        !tilted && rooms.length > 1 ? findContainingOrNearestPolygon(uv.u, uv.v, [...rooms]) : null;
    if (poly) {
        const us = poly.pts.map(p => p[0]);
        const vs = poly.pts.map(p => p[1]);
        const area = (Math.max(...us) - Math.min(...us)) * (Math.max(...vs) - Math.min(...vs));
        if (area / (view.vbW * view.vbH) <= MAX_HIGHLIGHT_ROOM_FRACTION) {
            return { kind: 'polygon', pointsAttr: poly.pointsAttr, pts: poly.pts };
        }
    }
    return { kind: 'zone', u: uv.u, v: uv.v };
}

export interface RouteWaypoint {
    index: number;
    isDestination: boolean;
    u: number;
    v: number;
}

/** Numbered stops of a route (its "Start" is the player, shown by the marker), last = destination. */
export function routeWaypointsFor(trail: MapTrail | null, view: MapView3D): RouteWaypoint[] {
    if (!trail || trail.nudgeOnly) return [];
    const stops = trail.waypoints.filter(w => w.label !== 'Start');
    return stops.map((wp, idx) => {
        const uv = projectWorldToMap3D(view, worldPoint(wp.world));
        return { index: idx + 1, isDestination: idx === stops.length - 1, u: uv.u, v: uv.v };
    });
}

export type BaseMapKind = 'mesh' | 'rendered' | 'rendered-cells' | 'vector' | 'raw' | 'none';

/**
 * The 3D mesh while tilted/rotated (or for the 3D view), else the render, the vector plan, the SVG.
 * A layer hiding cells (MAP-19) is drawn by the vector plan, the one drawing that knows its cells,
 * or by the render cut to the plan's drawn cells (MAP-27), and by nothing until the plan has
 * loaded; never by the mesh, which can't leave a cell out.
 */
export function baseMapKind(o: {
    hasMesh: boolean;
    tilted: boolean;
    showRendered: boolean;
    pitchDeg: number;
    hasRenderedUrl: boolean;
    hasVector: boolean;
    hidesCells?: boolean;
}): BaseMapKind {
    if (o.hidesCells) {
        if (!o.hasVector) return 'none';
        return o.showRendered && o.hasRenderedUrl && !o.tilted ? 'rendered-cells' : 'vector';
    }
    if (o.hasMesh && (o.tilted || (o.showRendered && o.pitchDeg < 89.2))) return 'mesh';
    if (o.showRendered && o.hasRenderedUrl) return 'rendered';
    /* A mesh but no pre-rendered image (Doom): the mesh, seen from above, is the textured view */
    if (o.hasMesh && o.showRendered) return 'mesh';
    return o.hasVector ? 'vector' : 'raw';
}

/*
 * MAP-19: a cell not explored, at level 2, is its shape in one flat fog: what's left, never what
 * it is. Every unexplored shape is inked in the fog colour, fill where it had a fill and line where
 * it had a line, and they're drawn together in one group (`.map-unexplored`) that is faded as a
 * whole, so shapes that overlap don't darken and its rooms' lines don't read as rooms.
 */
export const FOG_INK = 'var(--plan-line-muted)';

/* a shape with no fill is filled (SVG's default black); one with no stroke has no line */
function fogPaint(paint: VectorShape['paint']): VectorShape['paint'] {
    return {
        fill: paint.fill === 'none' ? 'none' : FOG_INK,
        stroke: paint.stroke === undefined || paint.stroke === 'none' ? 'none' : FOG_INK,
    };
}

function VectorShapeEl({ shape: s, unexplored }: { shape: VectorShape; unexplored: boolean }) {
    const props = {
        ...s.attrs,
        style: unexplored ? fogPaint(s.paint) : s.paint,
        ...(s.cell !== undefined ? { 'data-cell': s.cell } : {}),
        ...(unexplored ? { className: 'is-unexplored' } : {}),
    };
    switch (s.kind) {
        case 'rect':
            return <rect {...props} />;
        case 'line':
            return <line {...props} />;
        case 'polygon':
            return <polygon {...props} />;
        case 'polyline':
            return <polyline {...props} />;
        case 'circle':
            return <circle {...props} />;
        case 'path':
            return <path {...props} />;
    }
}

/** The cells not explored, as one fog (MAP-19); nothing when there are none. */
function UnexploredFog({ shapes }: { shapes: readonly VectorShape[] }) {
    if (shapes.length === 0) return null;
    return (
        <g className="map-unexplored">
            {shapes.map((s, idx) => (
                <VectorShapeEl key={idx} shape={s} unexplored />
            ))}
        </g>
    );
}

function VectorFloorplan({
    plan,
    view,
    rotate,
    cellView,
}: {
    plan: ParsedVectorFloorplan;
    view: MapView3D;
    rotate?: string;
    cellView: CellView;
}) {
    return (
        <svg
            className="map-vector-svg"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
            shape-rendering="geometricPrecision"
            style={rotate ? { transform: rotate } : undefined}
        >
            {plan.shapes.map((s, idx) =>
                cellView(s.cell) === 'shown' ? (
                    <VectorShapeEl key={idx} shape={s} unexplored={false} />
                ) : null,
            )}
            {/* last, as one: a backdrop drawn after it would cover it */}
            <UnexploredFog shapes={plan.shapes.filter(s => cellView(s.cell) === 'masked')} />
        </svg>
    );
}

/* shapes with an area: a line or an open polyline cuts nothing out of a picture */
const CLIP_KINDS = new Set<VectorShape['kind']>(['rect', 'polygon', 'path', 'circle']);

/**
 * MAP-27: the render, cut to the shapes of the cells the level draws whole; a cell not explored
 * at level 2 is the fog the vector plan draws it as (MAP-19); a withheld cell is nothing. A shape naming no cell is drawn as the plan draws it and cuts nothing: it claims no
 * room, so it can't uncover the picture of one.
 */
function RenderedCells({
    url,
    plan,
    view,
    cellView,
}: {
    url: string;
    plan: ParsedVectorFloorplan;
    view: MapView3D;
    cellView: CellView;
}) {
    const clipId = `map-cells-${useId().replace(/:/g, '')}`;
    const shown = plan.shapes.filter(
        s => s.cell !== undefined && CLIP_KINDS.has(s.kind) && cellView(s.cell) === 'shown',
    );
    const untagged = plan.shapes.filter(s => s.cell === undefined);
    const fog = plan.shapes.filter(s => cellView(s.cell) === 'masked');
    return (
        <svg
            className="map-vector-svg map-rendered-cells"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
        >
            {untagged.map((s, idx) => (
                <VectorShapeEl key={`u${idx}`} shape={s} unexplored={false} />
            ))}
            <defs>
                <clipPath id={clipId}>
                    {shown.map((s, idx) => (
                        <ClipShape key={idx} shape={s} />
                    ))}
                </clipPath>
            </defs>
            <image
                href={url}
                x="0"
                y="0"
                width={view.vbW}
                height={view.vbH}
                preserveAspectRatio="none"
                clipPath={`url(#${clipId})`}
            />
            <UnexploredFog shapes={fog} />
        </svg>
    );
}

function ClipShape({ shape: s }: { shape: VectorShape }) {
    const props = { ...s.attrs, ...(s.cell !== undefined ? { 'data-cell': s.cell } : {}) };
    switch (s.kind) {
        case 'rect':
            return <rect {...props} />;
        case 'polygon':
            return <polygon {...props} />;
        case 'circle':
            return <circle {...props} />;
        case 'path':
            return <path {...props} />;
        case 'line':
        case 'polyline':
            return null;
    }
}

export function BaseMap(props: {
    kind: BaseMapKind;
    view: MapView3D;
    gameId: string | null | undefined;
    assetRev: string;
    imageExt: 'webp' | 'png';
    tilted: boolean;
    renderedUrl: string | null;
    rawSvgUrl: string;
    plan: ParsedVectorFloorplan | null;
    /** what the spoiler level draws of each cell (MAP-19) */
    cellView: CellView;
    onCenterYLoaded: (y: number) => void;
}) {
    const { kind, view } = props;
    /* flat images rotate with the camera's yaw (the mesh projects itself) */
    const rotate = props.tilted ? `rotate(${(-view.angles.yawDeg).toFixed(1)}deg)` : undefined;
    if (kind === 'mesh' && props.gameId) {
        return (
            <Map3DCanvas
                gameId={props.gameId}
                assetRev={props.assetRev}
                imageExt={props.imageExt}
                layer={view.layer}
                vbW={view.vbW}
                vbH={view.vbH}
                angles={view.angles}
                pivotY={view.pivotY ?? 0}
                onCenterYLoaded={props.onCenterYLoaded}
            />
        );
    }
    if (kind === 'rendered' && props.renderedUrl) {
        return (
            <img
                src={props.renderedUrl}
                alt={view.layer.name}
                className="map-img map-rendered-3d"
                style={rotate ? { transform: rotate } : undefined}
                draggable={false}
            />
        );
    }
    /* never the raw SVG in its place: it draws every cell */
    if (kind === 'rendered-cells')
        return props.renderedUrl && props.plan ? (
            <RenderedCells
                url={props.renderedUrl}
                plan={props.plan}
                view={view}
                cellView={props.cellView}
            />
        ) : null;
    if (kind === 'vector' && props.plan)
        return (
            <VectorFloorplan
                plan={props.plan}
                view={view}
                rotate={rotate}
                cellView={props.cellView}
            />
        );
    if (kind === 'none') return null;
    return (
        <img src={props.rawSvgUrl} alt={view.layer.name} className="map-img" draggable={false} />
    );
}

/* While tilted, a dashed stem drops from each raised pin to its spot on the floor. */
function ElevationStems({
    landmarks,
    view,
}: {
    landmarks: readonly MapLandmark[];
    view: MapView3D;
}) {
    if (view.angles.pitchDeg >= 84) return null;
    return (
        <>
            {landmarks.map(lm => {
                const p = projectWorldToMap3D(view, worldPoint(lm.world));
                if (Math.abs(p.v - p.floorV) < 3) return null;
                return (
                    <g key={`stem-${lm.id}`}>
                        <line
                            x1={p.floorU.toFixed(1)}
                            y1={p.floorV.toFixed(1)}
                            x2={p.u.toFixed(1)}
                            y2={p.v.toFixed(1)}
                            stroke="rgba(34, 32, 29, 0.42)"
                            strokeWidth="1.35"
                            strokeDasharray="2 2"
                            vectorEffect="non-scaling-stroke"
                        />
                        <circle
                            cx={p.floorU.toFixed(1)}
                            cy={p.floorV.toFixed(1)}
                            r="2.5"
                            fill="rgba(34, 32, 29, 0.35)"
                        />
                    </g>
                );
            })}
        </>
    );
}

function NudgeHighlightShape({ highlight }: { highlight: NudgeHighlight | null }) {
    const common = {
        stroke: '#C83E2B',
        strokeDasharray: '7 5',
        vectorEffect: 'non-scaling-stroke' as const,
    };
    if (highlight?.kind === 'polygon') {
        return (
            <polygon
                points={highlight.pointsAttr}
                fill="rgba(200, 62, 43, 0.13)"
                strokeWidth="2.5"
                {...common}
            />
        );
    }
    if (highlight?.kind === 'zone') {
        return (
            <circle
                cx={highlight.u.toFixed(1)}
                cy={highlight.v.toFixed(1)}
                r="44"
                fill="rgba(200, 62, 43, 0.12)"
                strokeWidth="2.25"
                {...common}
            />
        );
    }
    return null;
}

export function MapOverlay(props: {
    view: MapView3D;
    landmarks: readonly MapLandmark[];
    nudgeHighlight: NudgeHighlight | null;
    walkedLineRef: RefObject<SVGPolylineElement | null>;
    routePathRef: RefObject<SVGPathElement | null>;
}) {
    const { view } = props;
    return (
        <svg
            className="map-trail-overlay"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
        >
            <ElevationStems landmarks={props.landmarks} view={view} />
            <NudgeHighlightShape highlight={props.nudgeHighlight} />
            {/* walked trail and route: points/path set every frame by useMapAnimation */}
            <polyline
                ref={props.walkedLineRef}
                fill="none"
                stroke="rgba(58, 54, 48, 0.38)"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="3 5"
                vectorEffect="non-scaling-stroke"
                points=""
            />
            <path
                ref={props.routePathRef}
                className="map-route-line"
                fill="none"
                stroke="#C83E2B"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="8 6"
                vectorEffect="non-scaling-stroke"
                d=""
            />
        </svg>
    );
}

export function RouteWaypoints({
    waypoints,
    view,
}: {
    waypoints: readonly RouteWaypoint[];
    view: MapView3D;
}) {
    return (
        <>
            {waypoints.map(wp => {
                const style = {
                    left: `${((wp.u / view.vbW) * 100).toFixed(2)}%`,
                    top: `${((wp.v / view.vbH) * 100).toFixed(2)}%`,
                };
                return wp.isDestination ? (
                    <div key={`wp-${wp.index}`} className="trail-wp-dest" style={style} />
                ) : (
                    <div key={`wp-${wp.index}`} className="trail-wp-step" style={style}>
                        {wp.index}
                    </div>
                );
            })}
        </>
    );
}
