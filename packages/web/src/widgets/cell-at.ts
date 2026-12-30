import type { ParsedVectorFloorplan, VectorShape } from '../map/floorplan.js';
import { pointInPolygon } from '../map/floorplan.js';

/*
 * SPOILERS-85: the cell a drawing holds at a point, for a pin that names none. Only shapes with an
 * area count, as in the Map's own cut. A path is read when it is straight lines (M, L, H, V, Z);
 * one with curves or arcs says nothing, so a pin there finds no cell and its picture is drawn whole.
 */

const AREA_KINDS = new Set<VectorShape['kind']>(['rect', 'polygon', 'circle', 'path']);
type Point = [number, number];

const num = (shape: VectorShape, key: string): number => Number(shape.attrs[key] ?? 0);

function pointsOf(attr: string | undefined): Point[] {
    const n = (attr ?? '')
        .split(/[\s,]+/)
        .filter(t => t !== '')
        .map(Number);
    const out: Point[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i] ?? 0, n[i + 1] ?? 0]);
    return out;
}

/* the corners of a path of straight lines; null when it holds anything else */
function pathCorners(d: string): Point[] | null {
    const out: Point[] = [];
    let at: Point = [0, 0];
    for (const [, cmd = '', args = ''] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
        const letter = cmd.toUpperCase();
        if (letter === 'Z') continue;
        const v = args
            .split(/[\s,]+/)
            .filter(t => t !== '')
            .map(Number);
        const step = letter === 'H' || letter === 'V' ? 1 : 2;
        if (!'MLHV'.includes(letter) || v.length === 0 || v.length % step !== 0) return null;
        for (let i = 0; i < v.length; i += step) {
            at = moved(at, cmd, [v[i] ?? 0, v[i + 1] ?? 0]);
            out.push(at);
        }
    }
    return out;
}

/* the point a drawing command (M, L, H or V; `rel`: lower case) moves to */
function moved(from: Point, cmd: string, [a, b]: Point): Point {
    const [x, y] = from;
    const letter = cmd.toUpperCase();
    const [dx, dy] = cmd === letter ? [0, 0] : [x, y];
    if (letter === 'H') return [dx + a, y];
    if (letter === 'V') return [x, dy + a];
    return [dx + a, dy + b];
}

function covers(shape: VectorShape, u: number, v: number): boolean {
    switch (shape.kind) {
        case 'rect': {
            const [x, y] = [num(shape, 'x'), num(shape, 'y')];
            return (
                u >= x && u <= x + num(shape, 'width') && v >= y && v <= y + num(shape, 'height')
            );
        }
        case 'circle':
            return Math.hypot(u - num(shape, 'cx'), v - num(shape, 'cy')) <= num(shape, 'r');
        case 'polygon':
            return pointInPolygon(u, v, pointsOf(shape.attrs.points));
        case 'path': {
            const corners = pathCorners(shape.attrs.d ?? '');
            return corners !== null && corners.length >= 3 && pointInPolygon(u, v, corners);
        }
        case 'line':
        case 'polyline':
            return false;
    }
}

/** The cell whose area holds (u, v) in the drawing's own units; a cell's own area first. Only cells the
 * layer names count (`named`), as in the Map's own cut: a drawing may carry areas under ids the layer
 * doesn't name (Castlevania's squares), and a pin lifted there would never be drawn. */
export function findCellAt(
    plan: ParsedVectorFloorplan,
    u: number,
    v: number,
    named: (cell: string) => boolean,
): string | undefined {
    const tagged = [...plan.cellAreas, ...plan.shapes].filter(
        s => s.cell !== undefined && named(s.cell) && AREA_KINDS.has(s.kind),
    );
    return tagged.find(s => covers(s, u, v))?.cell;
}
