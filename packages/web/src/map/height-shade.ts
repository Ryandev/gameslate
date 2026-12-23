import { guard, type HeightsData } from '@gameslate/sdk';
import type { ParsedVectorFloorplan } from './floorplan.js';

/*
 * Maps shaded by height relative to the player (MAP-62 to MAP-67, #291). The maths is here, pure
 * and table-tested; heights-gl.ts runs the same maths on the graphics card, built from these
 * constants so the two can't drift (the shader source is tested for them).
 */

/** the player's own height, always; ground higher than them is drawn towards `light`, lower
 * towards `dark` (the maintainer's picture of 2026-12-23) */
export const HEIGHT_MID = '#5a6175';
export const HEIGHT_LIGHT = '#8a91a3';
export const HEIGHT_DARK = '#1d212d';
/** the curve's knee: the grey moves fastest within `reach / SHADE_KNEE` of the player's height */
export const SHADE_KNEE = 30;
/** a wall is near the player's height within `reach / WALL_NEAR_DIVISOR` (the picture's 60 units
 * for a reach of 900; #291 leaves the choice open) */
export const WALL_NEAR_DIVISOR = 15;

export type Rgb = readonly [number, number, number];

export const rgbOf = (hex: string): Rgb => {
    const n = Number.parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const MID = rgbOf(HEIGHT_MID);
const LIGHT = rgbOf(HEIGHT_LIGHT);
const DARK = rgbOf(HEIGHT_DARK);

function checkedReach(reach: number): void {
    guard(Number.isFinite(reach) && reach > 0, `height shading: reach ${reach} is not positive`);
}

/** How far from mid towards light or dark (0 to 1) ground `diff` units from the player is:
 * `log(1 + |d| / (reach / 30)) / log(31)`, 1 from the reach on. */
export function shadeAmount(diff: number, reach: number): number {
    guard(!Number.isNaN(diff), 'height shading: the height difference is not a number');
    checkedReach(reach);
    const t = Math.log(1 + Math.abs(diff) / (reach / SHADE_KNEE)) / Math.log(SHADE_KNEE + 1);
    return Math.min(t, 1);
}

/** The grey (0 to 255 per channel, not rounded) for ground `diff` above the player (below if
 * negative). */
export function shadeFor(diff: number, reach: number): Rgb {
    const t = shadeAmount(diff, reach);
    const end = diff > 0 ? LIGHT : DARK;
    const mix = (i: 0 | 1 | 2) => MID[i] + (end[i] - MID[i]) * t;
    return [mix(0), mix(1), mix(2)];
}

export function shadeHex(diff: number, reach: number): string {
    const [r, g, b] = shadeFor(diff, reach);
    return `#${[r, g, b].map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}

/** Depth for the nearest-floor test (smaller wins, 0 to 1, never equal for two heights): grows
 * with the distance from the player's height and stays below 1 however far. */
export function groundDepth(diff: number, reach: number): number {
    checkedReach(reach);
    const d = Math.abs(diff);
    return d / (d + reach);
}

export const wallNearBand = (reach: number): number => {
    checkedReach(reach);
    return reach / WALL_NEAR_DIVISOR;
};

/** Whether a wall spanning `bottom` to `top` is within `band` of the player's height `you`. */
export function isWallNear(bottom: number, top: number, you: number, band: number): boolean {
    return Math.max(bottom - you, you - top, 0) <= band;
}

/** What the shading is relative to: the player's height on their floor, the shown floor's middle
 * height when another is picked; null (draw the SVG) when there's none to go by. */
export function shadingReference(o: {
    playerY: number | undefined;
    onPlayerFloor: boolean;
    layer: { yRange?: readonly [number, number] };
}): number | null {
    if (o.onPlayerFloor)
        return o.playerY !== undefined && Number.isFinite(o.playerY) ? o.playerY : null;
    const range = o.layer.yRange;
    if (!range || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) return null;
    return (range[0] + range[1]) / 2;
}

/** The heights file beside a drawing's SVG URL (its revision query kept), or null. */
export function heightsUrlOf(svgUrl: string): string | null {
    const [path = '', query] = svgUrl.split('?');
    if (!path.endsWith('.svg')) return null;
    return `${path.slice(0, -'.svg'.length)}.heights.bin${query === undefined ? '' : `?${query}`}`;
}

export interface GroundShading {
    heights: HeightsData;
    reach: number;
    you: number;
}

/**
 * Whether the ground is drawn shaded, and by what (MAP-67, MAP-69): the plan says it has heights,
 * they loaded and passed the app's check, there is a height to be relative to, and no ground or
 * walls shape of the plan is tagged with a cell, which the shaded drawing couldn't hide or fog
 * (MAP-19). Null: the SVG is drawn as it is.
 */
export function groundShading(
    plan: ParsedVectorFloorplan | null,
    heights: HeightsData | null,
    reference: number | null,
): GroundShading | null {
    if (!plan || plan.heightsReach === undefined || !heights || reference === null) return null;
    if (plan.shapes.some(s => s.role !== undefined && s.cell !== undefined)) return null;
    return { heights, reach: plan.heightsReach, you: reference };
}
