import { MapRouteLine } from './MapRouteLine.js';
import { type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { CellView, MapLandmark, MapNotDrawn, MapTrail } from '@mabelguide/sdk';
import {
    findContainingOrNearestPolygon,
    type ParsedPolygon,
    type ParsedVectorFloorplan,
    type VectorShape,
} from './floorplan.js';
import { Map3DCanvas } from './Map3DCanvas.js';
import type { FlatSheet } from './flat-sheet.js';
import { MapFlatSheet, SheetCentre } from './MapFlatSheet.js';
import type { BaseMapKind } from './base-map-kind.js';
import { HybridOverlay, linesAlone, linesOverKind } from './MapHybridLines.js';
import { RenderedCells } from './MapRenderedCells.js';
import { UnexploredFog, VectorShapeEl } from './MapVectorShapes.js';
import { useShadedGround } from './HeightShadedGround.js';
import { splitAtGround, type GroundShading } from './height-shade.js';
import { findProjectWorldToMap3D, type MapView3D } from './map-projection.js';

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
    const uv = findProjectWorldToMap3D(view, worldPoint(dest.world));
    if (!uv) return null;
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
    return stops.flatMap((wp, idx) => {
        const uv = findProjectWorldToMap3D(view, worldPoint(wp.world));
        /* numbered by the route's own order, so a stop behind the camera leaves its number unused */
        if (!uv) return [];
        return [{ index: idx + 1, isDestination: idx === stops.length - 1, u: uv.u, v: uv.v }];
    });
}

function VectorFloorplan({
    plan,
    view,
    rotate,
    cellView,
    shading,
}: {
    plan: ParsedVectorFloorplan;
    view: MapView3D;
    rotate?: string;
    cellView: CellView;
    shading: GroundShading | null;
}) {
    const ground = useShadedGround(shading, view, rotate);
    const { under, over } = ground ? splitAtGround(plan.shapes) : { under: plan.shapes, over: [] };
    const fog = plan.shapes.filter(s => cellView(s.cell) === 'masked');
    const turned = rotate ? { transform: rotate } : {};
    return (
        <>
            <PlanSvg
                shapes={under}
                fog={ground ? [] : fog}
                view={view}
                cellView={cellView}
                style={turned}
            />
            {ground}
            {/* the shapes listed after the ground, over it: positioned, so painted over the canvas */}
            {ground ? (
                <PlanSvg
                    shapes={over}
                    fog={fog}
                    view={view}
                    cellView={cellView}
                    style={{ ...turned, position: 'absolute', inset: 0 }}
                />
            ) : null}
        </>
    );
}

function PlanSvg({
    shapes,
    fog,
    view,
    cellView,
    style,
}: {
    shapes: readonly VectorShape[];
    fog: readonly VectorShape[];
    view: MapView3D;
    cellView: CellView;
    style: CSSProperties;
}) {
    return (
        <svg
            className="map-vector-svg"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
            shape-rendering="geometricPrecision"
            style={Object.keys(style).length ? style : undefined}
        >
            {shapes.map((s, idx) =>
                cellView(s.cell) === 'shown' ? (
                    <VectorShapeEl key={idx} shape={s} unexplored={false} />
                ) : null,
            )}
            {/* last, as one: a backdrop drawn after it would cover it */}
            <UnexploredFog shapes={fog} />
        </svg>
    );
}

/** The base map, and over a picture in Hybrid the Outline's lines (MAP-213). */
export function BaseMap(props: BaseMapProps) {
    const { kind, plan } = props;
    const lines = props.hybridLines && plan && (
        <HybridOverlay
            plan={plan}
            cellView={props.cellView}
            shading={props.shading ?? null}
            vbW={props.view.vbW}
            vbH={props.view.vbH}
        />
    );
    /* no picture to go over (a plan still loading its picture's cells): the lines alone, never the
     * Outline's fills and height shading under a button that says Hybrid */
    if (lines && linesAlone(kind)) return lines;
    return (
        <>
            <GroundPicture {...props} />
            {lines && linesOverKind(kind) && lines}
        </>
    );
}

export type BaseMapProps = {
    kind: BaseMapKind;
    view: MapView3D;
    gameId: string | null | undefined;
    assetRev: string;
    imageExt: 'webp' | 'png';
    tilted: boolean;
    renderedUrl: string | null;
    rawSvgUrl: string;
    plan: ParsedVectorFloorplan | null;
    /** the plan is still being fetched: a floor hiding cells draws nothing until it comes (MAP-466) */
    planPending?: boolean;
    /** what the spoiler level draws of each cell (MAP-19) */
    cellView: CellView;
    /** the ground drawn by height relative to the player, when the plan has heights (MAP-65) */
    shading?: GroundShading | null;
    /** Hybrid, flat: the Outline's lines go over the picture; off when tilted, where they could not follow the floor */
    hybridLines?: boolean;
    /** a flat textured mesh with no picture of its own, in Render or Hybrid: lighter and sharp (MAP-216) */
    lifted?: boolean;
    onCenterYLoaded: (y: number) => void;
    /** the device can't draw the mesh (MAP-587) */
    onNoGraphics?: (why: MapNotDrawn) => void;
    /** the floor's mesh where it is a flat picture, drawn as one (MAP-598) */
    sheet?: FlatSheet | null;
    /** the mesh is still being read: whether it is a flat picture isn't known yet */
    meshPending?: boolean;
    /** the mesh didn't come, or can't be read: the Map says so, and it isn't known to be flat or not */
    meshUnread?: boolean;
};

/**
 * A picture of the ground with its stand-in beneath (MAP-564): the same picture, laid out at the
 * size it was last drawn sharp and stretched to the live zoom, shown only while a zoom is under way
 * (`.is-zooming` on the viewport). It is the same element as the real one, so a room the spoiler
 * level hides is hidden in it too (MAP-567).
 */
function GroundStandIn({ stand, children }: { stand: ReactNode; children: ReactNode }) {
    return (
        <div className="map-ground">
            {children}
            <div className="map-standin" aria-hidden="true">
                {stand}
            </div>
        </div>
    );
}

/** The ground's picture; none until its mesh is read, for no 3D canvas is made for what may be a flat sheet (MAP-598). */
function GroundPicture(props: BaseMapProps) {
    const { kind, sheet } = props;
    if (kind === 'mesh' && (props.meshPending || props.meshUnread)) return null;
    if (kind !== 'sheet' || !sheet) return <BaseMapPicture {...props} />;
    const drawn = <MapFlatSheet sheet={sheet} view={props.view} cellView={props.cellView} />;
    return (
        <GroundStandIn stand={drawn}>
            <SheetCentre sheet={sheet} onCenterYLoaded={props.onCenterYLoaded} />
            {drawn}
        </GroundStandIn>
    );
}

function BaseMapPicture(props: BaseMapProps) {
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
                lifted={props.lifted}
                cellView={props.cellView}
                onCenterYLoaded={props.onCenterYLoaded}
                onNoGraphics={props.onNoGraphics}
            />
        );
    }
    if (kind === 'rendered' && props.renderedUrl) {
        const picture = (hidden: boolean) => (
            <img
                src={props.renderedUrl ?? undefined}
                alt={hidden ? '' : view.layer.name}
                className="map-img map-rendered-3d"
                style={rotate ? { transform: rotate } : undefined}
                draggable={false}
            />
        );
        return <GroundStandIn stand={picture(true)}>{picture(false)}</GroundStandIn>;
    }
    /* never the raw SVG in its place: it draws every cell */
    if (kind === 'rendered-cells')
        return props.renderedUrl && props.plan ? (
            <GroundStandIn
                stand={
                    <RenderedCells
                        url={props.renderedUrl}
                        plan={props.plan}
                        view={view}
                        cellView={props.cellView}
                        pictureOnly
                    />
                }
            >
                <RenderedCells
                    url={props.renderedUrl}
                    plan={props.plan}
                    view={view}
                    cellView={props.cellView}
                />
            </GroundStandIn>
        ) : null;
    if (kind === 'vector' && props.plan)
        return (
            <VectorFloorplan
                plan={props.plan}
                view={view}
                rotate={rotate}
                cellView={props.cellView}
                shading={props.shading ?? null}
            />
        );
    if (kind === 'none') return null;
    const raw = (hidden: boolean) => (
        <img
            src={props.rawSvgUrl}
            alt={hidden ? '' : view.layer.name}
            className="map-img"
            draggable={false}
        />
    );
    return <GroundStandIn stand={raw(true)}>{raw(false)}</GroundStandIn>;
}

/* While tilted, a dashed stem drops from each raised pin to its spot on the floor. */
export function ElevationStems({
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
                const p = findProjectWorldToMap3D(view, worldPoint(lm.world));
                if (!p || Math.abs(p.v - p.floorV) < 3) return null;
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
    routeCasingRef: RefObject<SVGPathElement | null>;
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
            <MapRouteLine casingRef={props.routeCasingRef} lineRef={props.routePathRef} />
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
