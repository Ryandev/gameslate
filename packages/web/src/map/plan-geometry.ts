/*
 * The geometry Hybrid needs of a plan's shapes (MAP-240): the box of everything drawn, and whether
 * one shape is the frame round it: one closed four-sided box matching that box.
 */
import type { VectorShape } from './floorplan.js';

export type Box = { x0: number; y0: number; x1: number; y1: number };
type Pt = [number, number];

/* how close a frame's sides lie to the drawing's bounds, as a share of the drawing's size */
const FRAME_TOLERANCE = 0.005;

const nums = (s: string): number[] => (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/* how many numbers one point of a path command takes (its end point is the last two) */
const STEP: Record<string, number> = { C: 6, S: 4, Q: 4, A: 7 };

/* the points one path command adds, from where the pen is: `at` is moved to the last */
function commandPoints(cmd: string, n: readonly number[], at: Pt): Pt[] {
    const rel = cmd === cmd.toLowerCase();
    const up = cmd.toUpperCase();
    const out: Pt[] = [];
    if (up === 'Z') return out;
    const next = (x: number, y: number) => {
        at[0] = rel ? at[0] + x : x;
        at[1] = rel ? at[1] + y : y;
        out.push([at[0], at[1]]);
    };
    if (up === 'H') for (const v of n) next(v, rel ? 0 : at[1]);
    else if (up === 'V') for (const v of n) next(rel ? 0 : at[0], v);
    else {
        const step = STEP[up] ?? 2;
        for (let i = 0; i + step <= n.length; i += step)
            next(n[i + step - 2] ?? 0, n[i + step - 1] ?? 0);
    }
    return out;
}

const COMMANDS = /([MmLlHhVvZzCcSsQqTtAa])([^A-Za-z]*)/g;

/* a path's points, how many subpaths it has, and whether it is made of straight sides only */
function pathParts(d: string): { pts: Pt[]; subpaths: number; straight: boolean } {
    const at: Pt = [0, 0];
    const pts: Pt[] = [];
    let subpaths = 0;
    let straight = true;
    for (const [, cmd = '', args = ''] of d.matchAll(COMMANDS)) {
        if (cmd === 'M' || cmd === 'm') subpaths += 1;
        if (!/[MmLlHhVvZz]/.test(cmd)) straight = false;
        pts.push(...commandPoints(cmd, nums(args), at));
    }
    return { pts, subpaths, straight };
}

function boxOf(pts: readonly Pt[]): Box | null {
    if (pts.length === 0) return null;
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function pointsOf(points: string): Pt[] {
    const n = nums(points);
    const pts: Pt[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i] ?? 0, n[i + 1] ?? 0]);
    return pts;
}

/* every point a shape draws (a curve by its end points, a circle by its extremes) */
const POINTS_OF: Record<VectorShape['kind'], (a: Record<string, string>) => Pt[]> = {
    rect: a => {
        const [x = 0, y = 0, w = 0, h = 0] = [a.x, a.y, a.width, a.height].map(Number);
        return [
            [x, y],
            [x + w, y + h],
        ];
    },
    line: a => [
        [Number(a.x1), Number(a.y1)],
        [Number(a.x2), Number(a.y2)],
    ],
    circle: a => {
        const [cx = 0, cy = 0, r = 0] = [a.cx, a.cy, a.r].map(Number);
        return [
            [cx - r, cy - r],
            [cx + r, cy + r],
        ];
    },
    polygon: a => pointsOf(a.points ?? ''),
    polyline: a => pointsOf(a.points ?? ''),
    path: a => pathParts(a.d ?? '').pts,
};

const shapePoints = (s: VectorShape): Pt[] => POINTS_OF[s.kind](s.attrs);

/** The box of everything the plan draws, or null for a plan that draws nothing. */
export const drawnBox = (shapes: readonly VectorShape[]): Box | null =>
    boxOf(shapes.flatMap(shapePoints).filter(p => p.every(Number.isFinite)));

/* a path's straight sides when it is one subpath, else null */
function pathCorners(d: string): { pts: Pt[]; closed: boolean } | null {
    const parts = pathParts(d);
    return parts.subpaths === 1 && parts.straight
        ? { pts: parts.pts, closed: /[zZ]/.test(d) }
        : null;
}

/* the corners and whether the shape is closed, for a shape that can be a box; else null */
function outline(s: VectorShape): { pts: Pt[]; closed: boolean } | null {
    const a = s.attrs;
    if (s.kind === 'path') return pathCorners(a.d ?? '');
    if (s.kind === 'polygon') return { pts: pointsOf(a.points ?? ''), closed: true };
    if (s.kind === 'polyline') return { pts: pointsOf(a.points ?? ''), closed: false };
    return null;
}

/* a closed shape's corners, dropping the point that closes it back on the first; null if it isn't closed */
function closedCorners(s: VectorShape): Pt[] | null {
    if (s.kind === 'rect') {
        const b = boxOf(shapePoints(s));
        return (
            b && [
                [b.x0, b.y0],
                [b.x1, b.y0],
                [b.x1, b.y1],
                [b.x0, b.y1],
            ]
        );
    }
    const o = outline(s);
    if (!o) return null;
    const [first, last] = [o.pts[0], o.pts[o.pts.length - 1]];
    const returns =
        first && last && o.pts.length > 1 && first[0] === last[0] && first[1] === last[1];
    if (returns) return o.pts.slice(0, -1);
    return o.closed ? o.pts : null;
}

const near = (a: number, b: number, size: number) => Math.abs(a - b) <= FRAME_TOLERANCE * size;

/**
 * The frame round a drawing: one closed four-sided box, its four corners the corners of the box
 * that bounds everything drawn. A path with more corners or a second subpath is never one, however
 * far it spans (a room whose walls are one path is not a frame).
 */
export function isFrame(s: VectorShape, drawn: Box | null): boolean {
    const corners = closedCorners(s);
    if (!drawn || !corners || corners.length !== 4) return false;
    const { x0, y0, x1, y1 } = drawn;
    const [w, h] = [x1 - x0, y1 - y0];
    const at = (x: number, y: number) =>
        corners.some(([cx, cy]) => near(cx, x, w) && near(cy, y, h));
    return at(x0, y0) && at(x1, y0) && at(x1, y1) && at(x0, y1);
}
