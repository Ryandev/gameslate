import { useEffect } from 'react';
import type { MapLayer, MapTrail, NavLink, Position3D } from '@mabelguide/sdk';
import type { FloorChange, NavMap, Route } from '../nav/navMap.js';
import { nextTurn, routeStops, routeThrough, startingAt } from '../nav/routeThrough.js';
import { MARKER_EASE } from '../map/height-shade.js';
import { heldOnFloor } from '../map/held-on-floor.js';
import type { MapPoint } from '../map/zoomPresets.js';
import { waypointLayer } from '../map/map-focus.js';
import {
    findProjectWorldToMap3D,
    inRoomUnits,
    type Camera3DAngles,
    type MapView3D,
} from '../map/map-projection.js';
import type { Camera } from './useMapGestures.js';
import { useLatest } from './useLatest.js';
import { isSharedFloor } from '../session/sharedLayers.js';
import { playerWorldOn } from '../map/room-units.js';

/*
 * The map's animation loop (every frame, outside React): the player marker and the camera
 * following it, the walked breadcrumb trail, the route line from the player, and the wayfinding
 * arrow and distance readout. Elements are updated directly, so a frame costs no re-render.
 */

const FOLLOW_EASE = 0.2;
/* Closer than this (metres) the wayfinding readout says "Here". */
const ARRIVED_M = 2.2;
/* A height difference this big (metres) is worth an "↑ Higher" / "↓ Lower" hint. */
const ELEVATION_HINT_M = 2.8;

type Ref<T> = { current: T };

export interface AnimationEnv {
    layer: MapLayer;
    layers: readonly MapLayer[];
    vbW: number;
    vbH: number;
    showWalkedTrail: boolean;
    trail: MapTrail | null;
    /** Restarts the loop on a game switch. */
    gameId: string | null | undefined;
    /** World units per metre; without a pack there is no scale and no distance readout. */
    unitsPerMeter: number | undefined;
    positionRef: Ref<Position3D | null>;
    trailRef: Ref<Position3D[]>;
    angles3dRef: Ref<Camera3DAngles>;
    pivotYRef: Ref<number>;
    camRef: Ref<Camera>;
    geomRef: Ref<{ stW: number; stH: number; vpW: number; vpH: number }>;
    stageElRef: Ref<HTMLDivElement | null>;
    pinElRef: Ref<HTMLDivElement | null>;
    walkedLineRef: Ref<SVGPolylineElement | null>;
    aiRoutePathRef: Ref<SVGPathElement | null>;
    aiRouteCasingRef: Ref<SVGPathElement | null>;
    wayfindArrowRef: Ref<SVGSVGElement | null>;
    wayfindDistRef: Ref<HTMLSpanElement | null>;
    clampPan: (zoom: number, panX: number, panY: number) => { panX: number; panY: number };
    applyCameraDom: () => void;
    /** where the player can walk on this place's floors; null routes in straight lines */
    nav: NavMap | null;
    /** whether a link's condition (e.g. a key) holds in the live state */
    canPass: (link: NavLink) => boolean;
    /** the floor the player is on (the shown one may be another) */
    playerLayer: MapLayer;
    /** told where the route changes floor, whenever that changes */
    onFloorChanges: (changes: FloorChange[]) => void;
}

export interface LoopState {
    smoothU: number | null;
    smoothV: number | null;
    /** how the map was turned when the marker was last drawn */
    angles?: Camera3DAngles;
    lastTrailKey: string;
    /** the last planned route, re-planned when the player enters another area or it gets old */
    planned: { key: string; at: number; route: Route | null } | null;
    /** the floor changes last told, or null before the first frame */
    floorKey: string | null;
}

/* Re-plan at least this often while walking within one area (doors open, keys are picked up). */
const REPLAN_MS = 400;

/** The walkable route from the player through the trail's waypoints, or null (no graph or no way). */
function walkRoute(env: AnimationEnv, st: LoopState, pos: Position3D | null): Route | null {
    const trail = activeRoute(env.trail);
    if (!trail || !pos || !env.nav) return null;
    const player = env.playerLayer;
    const area = env.nav.areaAt(player.id, pos.x, pos.z, pos.y) ?? 'off';
    const key = `${trail.label}:${trail.waypoints.map(w => w.world.join(',')).join(';')}:${player.id}:${area}`;
    const now = performance.now();
    if (st.planned?.key !== key || now - st.planned.at > REPLAN_MS) {
        const at = [pos.x, pos.y, pos.z] as const;
        const stops = routeStops(trail, at, { nav: env.nav, layers: env.layers, player });
        st.planned = { key, at: now, route: routeThrough(env.nav, env.canPass, stops) };
    }
    const route = st.planned.route;
    /* between re-plans the line starts where the player is now */
    return route ? startingAt(route, [pos.x, pos.y, pos.z]) : null;
}

/* Tell the panel where the route changes floor, only when that changed. */
function reportFloorChanges(env: AnimationEnv, st: LoopState, walk: Route | null): void {
    const changes = walk?.floorChanges ?? [];
    const key = changes
        .map(c => `${c.from}>${c.to}@${c.at.map(n => n.toFixed(0)).join(',')}:${c.needs ?? ''}`)
        .join('|');
    if (key === st.floorKey) return;
    st.floorKey = key;
    env.onFloorChanges(changes);
}

const viewOf = (env: AnimationEnv): MapView3D => ({
    layer: env.layer,
    vbW: env.vbW,
    vbH: env.vbH,
    angles: env.angles3dRef.current,
    pivotY: env.pivotYRef.current,
});

const worldPoint = (w: readonly [number, number, number]) => ({
    x: w[0],
    y: w[1],
    z: w[2],
    headingDeg: 0,
});

/** A route still to follow (not just a nudge highlight), or null. */
const activeRoute = (trail: MapTrail | null) =>
    trail && !trail.nudgeOnly && trail.waypoints.length > 0 ? trail : null;

/* Keep the player centred while "follow" is on, easing the pan. */
function followPlayer(env: AnimationEnv, pctX: number, pctY: number): void {
    const c = env.camRef.current;
    if (!c.follow || !env.stageElRef.current) return;
    const { stW, stH, vpW, vpH } = env.geomRef.current;
    const target = env.clampPan(
        c.zoom,
        stW * 0.5 - (pctX / 100) * vpW * c.zoom,
        stH * 0.5 - (pctY / 100) * vpH * c.zoom,
    );
    c.panX += (target.panX - c.panX) * FOLLOW_EASE;
    c.panY += (target.panY - c.panY) * FOLLOW_EASE;
    env.applyCameraDom();
}

/* The marker eased toward `to`, but for a turn of the map, which it makes with the map: followed, it stays
 * where it is on the page and the map turns about it (MAP-648). */
function easedMarker(env: AnimationEnv, st: LoopState, to: MapPoint): MapPoint {
    const { yawDeg, pitchDeg } = env.angles3dRef.current;
    const isTurned = st.angles?.yawDeg !== yawDeg || st.angles.pitchDeg !== pitchDeg;
    const from =
        st.smoothU === null || st.smoothV === null ? null : { u: st.smoothU, v: st.smoothV };
    const ease = (now: number, next: number) => now + (next - now) * MARKER_EASE;
    const at = !from || isTurned ? to : { u: ease(from.u, to.u), v: ease(from.v, to.v) };
    const c = env.camRef.current;
    if (from && isTurned && c.follow) {
        const { vpW, vpH } = env.geomRef.current;
        c.panX -= ((at.u - from.u) / env.vbW) * vpW * c.zoom;
        c.panY -= ((at.v - from.v) / env.vbH) * vpH * c.zoom;
    }
    st.angles = { yawDeg, pitchDeg };
    st.smoothU = at.u;
    st.smoothV = at.v;
    return at;
}

export function updateMarker(env: AnimationEnv, st: LoopState, pos: Position3D | null): void {
    const pinEl = env.pinElRef.current;
    if (!pinEl) return;
    /* the player on a shared floor is the "you are here" of a pin, not a point of its own
     * coordinates (MAP-509) */
    if (!pos || isSharedFloor(env.layer)) {
        pinEl.style.opacity = '0';
        return;
    }
    const view = viewOf(env);
    const proj = findProjectWorldToMap3D(view, inRoomUnits(pos));
    /* behind a camera floor's camera the player isn't on its picture: no marker, no easing (MAP-549) */
    if (!proj) {
        pinEl.style.opacity = '0';
        return;
    }
    const { u, v } = easedMarker(env, st, heldOnFloor(view, proj));
    const pctX = (u / env.vbW) * 100;
    const pctY = (v / env.vbH) * 100;
    pinEl.style.opacity = '1';
    pinEl.style.left = `${pctX.toFixed(2)}%`;
    pinEl.style.top = `${pctY.toFixed(2)}%`;
    pinEl.style.transform = `translate(-50%, -50%) rotate(${proj.screenHeadingDeg.toFixed(1)}deg)`;
    followPlayer(env, pctX, pctY);
}

/* Redrawn only when the trail or the camera changed. Length alone freezes once the trail hits
 * its 250-point cap (oldest points shift out), so the key is the newest point, angles and pivot. */
export function drawWalkedTrail(env: AnimationEnv, st: LoopState): void {
    const line = env.walkedLineRef.current;
    if (!line) return;
    if (!env.showWalkedTrail || isSharedFloor(env.layer)) {
        line.setAttribute('points', '');
        st.lastTrailKey = '';
        return;
    }
    const trail = env.trailRef.current;
    const last = trail[trail.length - 1];
    const a = env.angles3dRef.current;
    const key = `${trail.length}:${last ? `${last.x},${last.y},${last.z}` : ''}:${a.yawDeg.toFixed(1)}:${a.pitchDeg.toFixed(1)}:${env.pivotYRef.current}`;
    if (key === st.lastTrailKey) return;
    st.lastTrailKey = key;
    const view = viewOf(env);
    const points = trail
        .filter(p => p.roomId === undefined || env.layer.rooms.includes(p.roomId))
        .flatMap(p => {
            const uv = findProjectWorldToMap3D(view, inRoomUnits(p));
            return uv ? [`${uv.u.toFixed(1)},${uv.v.toFixed(1)}`] : [];
        })
        .join(' ');
    line.setAttribute('points', points);
}

/* "M u,v L u,v …" for the points on the floor's picture; one behind a camera floor's camera is
 * left out (MAP-549). */
function visibleLine(view: MapView3D, points: readonly ReturnType<typeof worldPoint>[]): string[] {
    return points
        .flatMap(p => {
            const uv = findProjectWorldToMap3D(view, p);
            return uv ? [uv] : [];
        })
        .map((uv, i) => `${i === 0 ? 'M' : 'L'} ${uv.u.toFixed(1)},${uv.v.toFixed(1)}`);
}

/* the route's line and its casing (MAP-49) take the same path */
function setRouteD(env: AnimationEnv, d: string): void {
    env.aiRoutePathRef.current?.setAttribute('d', d);
    env.aiRouteCasingRef.current?.setAttribute('d', d);
}

/* From the player (when known) through each waypoint; the trail's own "Start" is replaced by them.
 * With walk graphs the line follows walkable ground, each floor's stretch drawn on that floor
 * only; otherwise it goes straight. */
export function drawRoute(env: AnimationEnv, pos: Position3D | null, walk: Route | null): void {
    if (!env.aiRoutePathRef.current) return;
    const route = activeRoute(env.trail);
    if (!route) {
        setRouteD(env, '');
        return;
    }
    const view = viewOf(env);
    if (walk) {
        const d = walk.legs
            .filter(leg => leg.layer === env.layer.id)
            .flatMap(leg => visibleLine(view, leg.points.map(worldPoint)))
            .join(' ');
        setRouteD(env, d);
        return;
    }
    const stops = route.waypoints.filter(wp => !(wp.label === 'Start' && pos)).map(wp => wp.world);
    const start = pos ? [worldPoint([pos.x, pos.y, pos.z])] : [];
    const line = visibleLine(view, [...start, ...stops.map(worldPoint)]);
    setRouteD(env, line.length >= 2 ? line.join(' ') : '');
}

/** "12m · ↑ Higher · Upper Floor": distance, height hint and the destination's floor if different. */
export function wayfindReadout(
    pos: Position3D,
    dest: { world: [number, number, number]; layerId?: string },
    unitsPerMeter: number,
    {
        floors,
        walk,
    }: {
        floors: { active: MapLayer; all: readonly MapLayer[] };
        /** the walkable route's length and what it needs, when there's a navigation graph */
        walk?: { walkLength: number; needs: readonly string[] };
    },
): string {
    const flatM =
        (walk?.walkLength ?? Math.hypot(dest.world[0] - pos.x, dest.world[2] - pos.z)) /
        unitsPerMeter;
    const upM = (dest.world[1] - pos.y) / unitsPerMeter;
    const dist = flatM < ARRIVED_M ? 'Here' : `${Math.max(1, Math.round(flatM))}m`;
    const elevation =
        Math.abs(upM) >= ELEVATION_HINT_M ? (upM > 0 ? ' · ↑ Higher' : ' · ↓ Lower') : '';
    const destFloor = dest.layerId ? floors.all.find(l => l.id === dest.layerId) : undefined;
    const floor = destFloor && destFloor.id !== floors.active.id ? ` · ${destFloor.name}` : '';
    const needs = walk?.needs.length ? ` · needs ${walk.needs.join(', ')}` : '';
    return `${dist}${elevation}${floor}${needs}`;
}

export function updateWayfind(env: AnimationEnv, pos: Position3D | null, walk: Route | null): void {
    const dest = activeRoute(env.trail)?.waypoints.at(-1);
    if (!dest || !pos) return;
    const view = viewOf(env);
    const p = findProjectWorldToMap3D(view, worldPoint([pos.x, pos.y, pos.z]));
    /* the arrow points at the route's next turn, not through the walls at the destination */
    const next = walk ? nextTurn(walk) : undefined;
    const d = findProjectWorldToMap3D(view, worldPoint(next ?? dest.world));
    const arrow = env.wayfindArrowRef.current;
    /* with either end behind a camera floor's camera there is no bearing on its picture; the
     * distance below is in the game's units and stays (MAP-549, MAP-550) */
    if (arrow && p && d) {
        /* one viewBox unit is as long across as down (the viewport has the floor's own aspect),
         * so the bearing is of the raw difference: 0 up, clockwise (MAP-552) */
        const bearingDeg = (Math.atan2(d.u - p.u, -(d.v - p.v)) * 180) / Math.PI;
        arrow.style.transform = `rotate(${bearingDeg.toFixed(1)}deg)`;
    }
    const label = env.wayfindDistRef.current;
    if (!label || env.unitsPerMeter === undefined) return;
    const destFloor = waypointLayer(dest, env.layers, env.layer, env.nav);
    const text = wayfindReadout(
        pos,
        { world: dest.world, layerId: destFloor.id },
        env.unitsPerMeter,
        {
            floors: { active: env.layer, all: env.layers },
            ...(walk ? { walk: { walkLength: walk.length, needs: walk.needs } } : {}),
        },
    );
    if (label.textContent !== text) label.textContent = text;
}

/** One frame: the marker and trail from the position as the game gives it, and the route and the
 * wayfinding from the player as a world point, the frame the pins are in (MAP-624). */
export function drawFrame(e: AnimationEnv, st: LoopState): void {
    const pos = e.positionRef.current;
    const world = playerWorldOn(e.playerLayer, pos);
    updateMarker(e, st, pos);
    drawWalkedTrail(e, st);
    const walk = walkRoute(e, st, world);
    drawRoute(e, world, walk);
    updateWayfind(e, world, walk);
    reportFloorChanges(e, st, walk);
}

export function useMapAnimation(env: AnimationEnv): void {
    const envRef = useLatest(env);
    const { layer, layers, vbW, vbH, showWalkedTrail, trail, gameId, unitsPerMeter } = env;
    const { positionRef, trailRef } = env;
    useEffect(() => {
        const st: LoopState = {
            smoothU: null,
            smoothV: null,
            lastTrailKey: '',
            planned: null,
            floorKey: null,
        };
        let rafId = 0;
        const tick = () => {
            drawFrame(envRef.current, st);
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
        /* The loop restarts (resetting the marker easing and trail cache) when these change. */
    }, [
        envRef,
        layer,
        layers,
        vbW,
        vbH,
        showWalkedTrail,
        trail,
        gameId,
        positionRef,
        trailRef,
        unitsPerMeter,
    ]);
}
