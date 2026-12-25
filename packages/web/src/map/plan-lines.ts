import type { CellView } from '@gameslate/sdk';
import { FILL_INKS, type ParsedVectorFloorplan, type VectorShape } from './floorplan.js';

/*
 * What of a plan is a line for Hybrid (MAP-240, MAP-241): a stroke with no role (`ground` and
 * `walls` are the Outline's height-shaded layers, MAP-71) and not in an ink meant for fills (a
 * background grid is drawn in the fill ink). The one frame round the whole drawing is a line to
 * draw but not one that makes a plan worth a Hybrid.
 */

/** what the Map has of a level's outline: no plan, a plan of fills (and at most a frame), or one with lines */
export type PlanKind = 'absent' | 'fills' | 'lines';

const FRAME_SHARE = 0.95;

type Box = { x0: number; y0: number; x1: number; y1: number };

const nums = (s: string): number[] => (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);

type Pt = [number, number];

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

/* the box of a path's points: absolute and relative commands (a curve by its end points) */
function pathBox(d: string): Box | null {
    const at: Pt = [0, 0];
    const pts = [...d.matchAll(/([MmLlHhVvZzCcSsQqTtAa])([^A-Za-z]*)/g)].flatMap(
        ([, cmd = '', args = '']) => commandPoints(cmd, nums(args), at),
    );
    return boxOf(pts);
}

function boxOf(pts: readonly Pt[]): Box | null {
    if (pts.length === 0) return null;
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function pointsBox(points: string): Box | null {
    const n = nums(points);
    const pts: Pt[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i] ?? 0, n[i + 1] ?? 0]);
    return boxOf(pts);
}

function boxOfShape(s: VectorShape): Box | null {
    const a = s.attrs;
    if (s.kind === 'rect') {
        const [x = 0, y = 0, w = 0, h = 0] = [a.x, a.y, a.width, a.height].map(Number);
        return { x0: x, y0: y, x1: x + w, y1: y + h };
    }
    if (s.kind === 'path') return pathBox(a.d ?? '');
    if (s.kind === 'polygon' || s.kind === 'polyline') return pointsBox(a.points ?? '');
    /* a line or a circle is no frame */
    return null;
}

/** The single shape that rings the whole drawing: a box nearly as wide and as tall as the view. */
export function isFrame(s: VectorShape, vbW: number, vbH: number): boolean {
    const b = boxOfShape(s);
    return b !== null && b.x1 - b.x0 >= FRAME_SHARE * vbW && b.y1 - b.y0 >= FRAME_SHARE * vbH;
}

/**
 * A stroke Hybrid draws as a line: no role (a `ground` stroke is a floor tile's edge, and a
 * `walls` one is shown by height, as the Outline's canvas shows them, MAP-71: left out until
 * Hybrid does the same), and not in a fill's ink.
 */
export const isLineShape = (s: VectorShape): boolean =>
    s.paint.stroke !== undefined && s.role === undefined && !FILL_INKS.has(s.paint.stroke);

/** The plan's lines of the cells the Outline draws whole (MAP-19, MAP-214). */
export function planLines(plan: ParsedVectorFloorplan, cellView: CellView): VectorShape[] {
    return plan.shapes.filter(s => isLineShape(s) && cellView(s.cell) === 'shown');
}

/** What the plan is: absent while it isn't there, 'lines' with a line beyond its one outer frame. */
export function planKind(plan: ParsedVectorFloorplan | null, vbW: number, vbH: number): PlanKind {
    if (plan === null) return 'absent';
    return plan.shapes.some(s => isLineShape(s) && !isFrame(s, vbW, vbH)) ? 'lines' : 'fills';
}
