import type { MapView3D } from './map-projection.js';
import { turnedPoint } from './mesh-turn.js';
import type { MapPoint } from './zoomPresets.js';

/*
 * A mark of something past the edge of its floor's picture is drawn at that edge (MAP-648): the edge of the
 * floor as it is turned. Turned, a floor's corners leave the straight box it filled, and a mark held to
 * that box stood far from its place on it.
 */

const TOP_DOWN = { yawDeg: 0, pitchDeg: 90 };
/* a mark's middle stays this far inside the edge, so that it is seen whole */
const INSET_SHARE = 0.01;

/** Where a mark is drawn, and the spot of the floor it is over or under, where that is known. */
type Drawn = MapPoint & { floorU?: number; floorV?: number };

const within = (n: number, of: number, inset: number) => Math.max(inset, Math.min(of - inset, n));

/** `at`, or the nearest place to it on the floor, `insetShare` of its size in from the edge. */
export function heldOnFloor(view: MapView3D, at: Drawn, insetShare = 0): MapPoint {
    const { angles, vbW, vbH } = view;
    const { floorU, floorV } = at;
    const isOverFloor = floorU !== undefined && floorV !== undefined;
    /* seen from the side, how high it is can't be told from how far back */
    if (!isOverFloor && angles.pitchDeg < TOP_DOWN.pitchDeg) return at;
    const under = isOverFloor ? { u: floorU, v: floorV } : at;
    const straight = turnedPoint(under, { from: angles, to: TOP_DOWN }, view);
    const kept = {
        u: within(straight.u, vbW, vbW * insetShare),
        v: within(straight.v, vbH, vbH * insetShare),
    };
    if (kept.u === straight.u && kept.v === straight.v) return at;
    const held = turnedPoint(kept, { from: TOP_DOWN, to: angles }, view);
    return { u: at.u + held.u - under.u, v: at.v + held.v - under.v };
}

/** Where a mark stands on the Map, held to the floor, as its element's style. */
export function markPlace(view: MapView3D, at: Drawn): { left: string; top: string } {
    const { u, v } = heldOnFloor(view, at, INSET_SHARE);
    return {
        left: `${((u / view.vbW) * 100).toFixed(2)}%`,
        top: `${((v / view.vbH) * 100).toFixed(2)}%`,
    };
}
