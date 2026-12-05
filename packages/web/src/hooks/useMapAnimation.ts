import { useEffect } from 'react';
import type { MapLayer, MapTrail, NavLink, Position3D } from '@gameslate/sdk';
import type { NavMap, Route, RoutePoint } from '../nav/navMap.js';
import { projectWorldToMap3D, type Camera3DAngles, type MapView3D } from '../map-projection.js';
import type { Camera } from './useMapGestures.js';
import { useLatest } from './useLatest.js';

/*
 * The map's animation loop (every frame, outside React): the player marker and the camera
 * following it, the walked breadcrumb trail, the route line from the player, and the wayfinding
 * arrow and distance readout. Elements are updated directly, so a frame costs no re-render.
 */

/* Marker easing per frame (0..1): smooths 10 Hz position samples into 60 fps movement. */
const MARKER_EASE = 0.35;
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
    wayfindArrowRef: Ref<SVGSVGElement | null>;
    wayfindDistRef: Ref<HTMLSpanElement | null>;
    clampPan: (zoom: number, panX: number, panY: number) => { panX: number; panY: number };
    applyCameraDom: () => void;
    /** where the player can walk on this floor; null routes in straight lines */
    nav: NavMap | null;
    /** whether a link's condition (e.g. a key) holds in the live state */
    canPass: (link: NavLink) => boolean;
}

interface LoopState {
    smoothU: number | null;
    smoothV: number | null;
    lastTrailKey: string;
    /** the last planned route, re-planned when the player enters another area or it gets old */
    planned: { key: string; at: number; route: Route | null } | null;
}

/* Re-plan at least this often while walking within one area (doors open, keys are picked up). */
const REPLAN_MS = 400;

const routeDestinations = (trail: MapTrail, pos: Position3D) =>
    trail.waypoints.filter(wp => !(wp.label === 'Start' && pos)).map(wp => wp.world);

/** The walkable route from the player through the trail's waypoints, or null (no graph or no way). */
function walkRoute(env: AnimationEnv, st: LoopState, pos: Position3D | null): Route | null {
    const trail = activeRoute(env.trail);
    if (!trail || !pos || !env.nav) return null;
    const key = `${trail.label}:${trail.waypoints.map(w => w.world.join(',')).join(';')}:${env.nav.areaAt(pos.x, pos.z) ?? 'off'}`;
    const now = performance.now();
    if (st.planned?.key !== key || now - st.planned.at > REPLAN_MS) {
        st.planned = {
            key,
            at: now,
            route: planLegs(env.nav, env.canPass, pos, routeDestinations(trail, pos)),
        };
    }
    const route = st.planned.route;
    if (!route) return null;
    /* between re-plans the line starts where the player is now */
    return { ...route, points: [[pos.x, pos.y, pos.z], ...route.points.slice(1)] };
}

/* Each leg follows the graph; a leg it can't route (a stop off the walkable map) goes straight,
 * without spoiling the rest of the route. */
function planLegs(
    nav: NavMap,
    canPass: (l: NavLink) => boolean,
    pos: Position3D,
    dests: ReadonlyArray<readonly [number, number, number]>,
): Route | null {
    let from: readonly [number, number, number] = [pos.x, pos.y, pos.z];
    const out: Route = { points: [[pos.x, pos.y, pos.z]], length: 0, needs: [] };
    for (const dest of dests) {
        const leg = nav.plan([from[0], from[2]], [dest[0], dest[2]], canPass);
        const points: RoutePoint[] = leg?.points ?? [[...from], [...dest]];
        out.points.push(...points.slice(1));
        out.length += leg?.length ?? Math.hypot(dest[0] - from[0], dest[2] - from[2]);
        out.needs = [...new Set([...out.needs, ...(leg?.needs ?? [])])];
        from = dest;
    }
    return out.points.length >= 2 ? out : null;
}

const viewOf = (env: AnimationEnv): MapView3D => ({
    layer: env.layer,
    vbW: env.vbW,
    vbH: env.vbH,
    angles: env.angles3dRef.current,
    pivotY: env.pivotYRef.current,
});

const worldPoint = (w: [number, number, number]) => ({ x: w[0], y: w[1], z: w[2], headingDeg: 0 });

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

function updateMarker(env: AnimationEnv, st: LoopState, pos: Position3D | null): void {
    const pinEl = env.pinElRef.current;
    if (!pinEl) return;
    if (!pos) {
        pinEl.style.opacity = '0';
        return;
    }
    const proj = projectWorldToMap3D(viewOf(env), pos);
    st.smoothU = st.smoothU === null ? proj.u : st.smoothU + (proj.u - st.smoothU) * MARKER_EASE;
    st.smoothV = st.smoothV === null ? proj.v : st.smoothV + (proj.v - st.smoothV) * MARKER_EASE;
    const pctX = Math.max(0, Math.min(100, (st.smoothU / env.vbW) * 100));
    const pctY = Math.max(0, Math.min(100, (st.smoothV / env.vbH) * 100));
    pinEl.style.opacity = '1';
    pinEl.style.left = `${pctX.toFixed(2)}%`;
    pinEl.style.top = `${pctY.toFixed(2)}%`;
    pinEl.style.transform = `translate(-50%, -50%) rotate(${proj.screenHeadingDeg.toFixed(1)}deg)`;
    followPlayer(env, pctX, pctY);
}

/* Redrawn only when the trail or the camera changed. Length alone freezes once the trail hits
 * its 250-point cap (oldest points shift out), so the key is the newest point, angles and pivot. */
function drawWalkedTrail(env: AnimationEnv, st: LoopState): void {
    const line = env.walkedLineRef.current;
    if (!line) return;
    if (!env.showWalkedTrail) {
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
        .map(p => {
            const uv = projectWorldToMap3D(view, p);
            return `${uv.u.toFixed(1)},${uv.v.toFixed(1)}`;
        })
        .join(' ');
    line.setAttribute('points', points);
}

/* From the player (when known) through each waypoint; the trail's own "Start" is replaced by them.
 * With a navigation graph the line follows walkable ground; otherwise it goes straight. */
function drawRoute(env: AnimationEnv, pos: Position3D | null, walk: Route | null): void {
    const path = env.aiRoutePathRef.current;
    if (!path) return;
    const route = activeRoute(env.trail);
    if (!route) {
        path.setAttribute('d', '');
        return;
    }
    const view = viewOf(env);
    if (walk) {
        const d = walk.points
            .map((p, i) => {
                const uv = projectWorldToMap3D(view, worldPoint(p));
                return `${i === 0 ? 'M' : 'L'} ${uv.u.toFixed(1)},${uv.v.toFixed(1)}`;
            })
            .join(' ');
        path.setAttribute('d', d);
        return;
    }
    const pts: Array<[number, number]> = [];
    if (pos) {
        const p = projectWorldToMap3D(view, pos);
        pts.push([p.u, p.v]);
    }
    for (const wp of route.waypoints) {
        if (wp.label === 'Start' && pos) continue;
        const uv = projectWorldToMap3D(view, worldPoint(wp.world));
        pts.push([uv.u, uv.v]);
    }
    const d =
        pts.length >= 2
            ? pts
                  .map(([u, v], i) => `${i === 0 ? 'M' : 'L'} ${u.toFixed(1)},${v.toFixed(1)}`)
                  .join(' ')
            : '';
    path.setAttribute('d', d);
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

function updateWayfind(env: AnimationEnv, pos: Position3D | null, walk: Route | null): void {
    const dest = activeRoute(env.trail)?.waypoints.at(-1);
    if (!dest || !pos) return;
    const view = viewOf(env);
    const p = projectWorldToMap3D(view, pos);
    /* the arrow points at the route's next turn, not through the walls at the destination */
    const next = walk?.points[1];
    const d = projectWorldToMap3D(view, worldPoint(next ?? dest.world));
    const arrow = env.wayfindArrowRef.current;
    if (arrow) {
        const bearingDeg =
            (Math.atan2((d.u - p.u) / env.vbW, -(d.v - p.v) / env.vbH) * 180) / Math.PI;
        arrow.style.transform = `rotate(${bearingDeg.toFixed(1)}deg)`;
    }
    const label = env.wayfindDistRef.current;
    if (!label || env.unitsPerMeter === undefined) return;
    const text = wayfindReadout(pos, dest, env.unitsPerMeter, {
        floors: { active: env.layer, all: env.layers },
        ...(walk ? { walk: { walkLength: walk.length, needs: walk.needs } } : {}),
    });
    if (label.textContent !== text) label.textContent = text;
}

export function useMapAnimation(env: AnimationEnv): void {
    const envRef = useLatest(env);
    const { layer, layers, vbW, vbH, showWalkedTrail, trail, gameId, unitsPerMeter } = env;
    const { positionRef, trailRef } = env;
    useEffect(() => {
        const st: LoopState = { smoothU: null, smoothV: null, lastTrailKey: '', planned: null };
        let rafId = 0;
        const tick = () => {
            const e = envRef.current;
            const pos = e.positionRef.current;
            updateMarker(e, st, pos);
            drawWalkedTrail(e, st);
            const walk = walkRoute(e, st, pos);
            drawRoute(e, pos, walk);
            updateWayfind(e, pos, walk);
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
