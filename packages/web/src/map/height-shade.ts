import { guard, type HeightsData } from '@mabelguide/sdk';
import type { CellView } from '@mabelguide/sdk';
import type { ParsedVectorFloorplan } from './floorplan.js';

/*
 * Maps shaded by height relative to the player (MAP-65 to MAP-70, #291). The maths is here, pure
 * and table-tested; heights-gl.ts runs the same maths on the graphics card, built from these
 * constants so the two can't drift (the shader source is tested for them).
 */

/** the player's own height, always; ground higher than them is drawn towards `light`, lower
 * towards `dark` (the maintainer's picture of 2026-12-23) */
export const HEIGHT_MID = '#5a6175';
export const HEIGHT_LIGHT = '#8a91a3';
export const HEIGHT_DARK = '#383e4e';
/** A wall's line: under the white of the player's arrow, so that stays the brightest thing. */
export const HEIGHT_WALL = '#c8cedb';
/** the curve's knee: the grey moves fastest within `reach / SHADE_KNEE` of the player's height */
export const SHADE_KNEE = 30;
/** a wall is near the player's height within `reach / WALL_NEAR_DIVISOR` (the picture's 60 units
 * for a reach of 900; #291 leaves the choice open) */
export const WALL_NEAR_DIVISOR = 15;

/** The share of the way to the newest sample the player's marker, and the shading, move a frame:
 * smooths 10 Hz samples into 60 fps movement. */
export const MARKER_EASE = 0.35;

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

/** Closer than this share of the reach to the height it is easing to, the shading is there. */
const EASED_SHARE = 1 / 2000;

/** The next frame's height on the way from the one shown to the player's (MAP-90): eased as their
 * marker is, so the greys glide between samples; at once for the first frame of a drawing. */
export function easedHeight(shown: number | null, you: number, reach: number): number {
    if (shown === null) return you;
    const next = shown + (you - shown) * MARKER_EASE;
    return Math.abs(you - next) <= reach * EASED_SHARE ? you : next;
}

/** What the shading is relative to: the player's height on their floor, the shown floor's own
 * ground height (`medianHeightWithin`) when another is picked; null (draw the SVG) when there's
 * none to go by. */
export function shadingReference(o: {
    playerY: number | undefined;
    onPlayerFloor: boolean;
    floorHeight: number | null;
}): number | null {
    if (!o.onPlayerFloor) return o.floorHeight;
    return o.playerY !== undefined && Number.isFinite(o.playerY) ? o.playerY : null;
}

/** Whether slot `slot` (a triangle's or wall's cell; undefined or 0 for none) is drawn. */
export function isShown(slot: number | undefined, shown: Uint8Array): boolean {
    return slot === undefined || slot === 0 || shown[slot] === 1;
}

/**
 * Which of a heights file's cells are drawn (MAP-110): a byte a slot, slot 0 (no cell) always 1,
 * null for a file that names no cells. A cell is drawn only where the layer shows it, so the
 * ground and walls of a masked or withheld room are left out (MAP-19) at every spoiler level.
 */
export function shownCells(heights: HeightsData, cellView: CellView): Uint8Array | null {
    if (!heights.cells) return null;
    const out = new Uint8Array(heights.cells.names.length + 1);
    out[0] = 1;
    heights.cells.names.forEach((name, i) => {
        out[i + 1] = cellView(name) === 'shown' ? 1 : 0;
    });
    return out;
}

/** `next`, or the `prev` that holds the same bytes, so a poll that changes nothing sends nothing. */
export function stableCells(prev: Uint8Array | null, next: Uint8Array | null): Uint8Array | null {
    if (prev === null || next === null || prev.length !== next.length) return next;
    return prev.every((b, i) => b === next[i]) ? prev : next;
}

/** The mean height of each triangle of a cell shown (all of them without `shown`). */
function meanHeights(heights: HeightsData, shown: Uint8Array | null): number[] {
    const out: number[] = [];
    const t = heights.triangles;
    for (let i = 0; i + 8 < t.length; i += 9) {
        if (shown && !isShown(heights.cells?.triangles[i / 9], shown)) continue;
        out.push(((t[i + 2] ?? 0) + (t[i + 5] ?? 0) + (t[i + 8] ?? 0)) / 3);
    }
    return out;
}

/**
 * The median height of the ground (a triangle by its mean height) inside a floor's `yRange`, or
 * null: the middle of the range is no height when an end is open (a top floor to +100000), so a
 * picked floor is shaded around where its own ground is (MAP-70). Ground of a cell not drawn
 * (`shown`, MAP-113) is no ground to go by.
 */
export function medianHeightWithin(
    heights: HeightsData,
    yRange: readonly [number, number] | undefined,
    shown: Uint8Array | null = null,
): number | null {
    if (!yRange || !Number.isFinite(yRange[0]) || !Number.isFinite(yRange[1])) return null;
    const inside = meanHeights(heights, shown).filter(m => m >= yRange[0] && m <= yRange[1]);
    if (inside.length === 0) return null;
    inside.sort((a, b) => a - b);
    const mid = inside.length >> 1;
    return inside.length % 2
        ? (inside[mid] ?? null)
        : ((inside[mid - 1] ?? 0) + (inside[mid] ?? 0)) / 2;
}

/**
 * A plan's shapes cut at its first ground or walls shape (MAP-71): `layers` run bottom to top, so
 * what came before the ground (water under it) is drawn under the shaded ground and what came
 * after (edges, cells) over it. The ground and walls shapes themselves are in neither.
 */
export function splitAtGround<T extends { role?: 'ground' | 'walls' | undefined }>(
    shapes: readonly T[],
): { under: T[]; over: T[] } {
    const first = shapes.findIndex(s => s.role !== undefined);
    if (first < 0) return { under: [...shapes], over: [] };
    return {
        under: shapes.slice(0, first),
        over: shapes.slice(first).filter(s => s.role === undefined),
    };
}

/** The heights file beside a drawing's SVG URL (its revision query kept), or null. */
export function heightsUrlOf(svgUrl: string): string | null {
    const [path = '', query] = svgUrl.split('?');
    if (!path.endsWith('.svg')) return null;
    return `${path.slice(0, -'.svg'.length)}.heights.bin${query === undefined ? '' : `?${query}`}`;
}

export interface GroundShading {
    heights: HeightsData;
    /** the cells drawn (`shownCells`); absent when the heights name none */
    shown?: Uint8Array;
    reach: number;
    you: number;
}

/**
 * Whether the ground is drawn shaded, and by what (MAP-70, MAP-72): the plan says it has heights,
 * they loaded and passed the app's check, there is a height to be relative to, and where a ground
 * or walls shape of the plan is tagged with a cell the heights name cells too (MAP-111), so the
 * shaded drawing can hide and fog them (MAP-19). Null: the SVG is drawn as it is.
 */
export function groundShading(
    plan: ParsedVectorFloorplan | null,
    heights: HeightsData | null,
    reference: number | null,
    shown: Uint8Array | null = null,
): GroundShading | null {
    if (!plan || plan.heightsReach === undefined || !heights || reference === null) return null;
    const tagged = plan.shapes.some(s => s.role !== undefined && s.cell !== undefined);
    if (tagged && !heights.cells) return null;
    return { heights, reach: plan.heightsReach, you: reference, ...(shown ? { shown } : {}) };
}
