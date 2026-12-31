import type { VectorShape } from './floorplan.js';

/*
 * The corners of a drawing's shapes, for a question about where they are: which room holds a point
 * (widgets/cell-at.ts) and what box the drawn rooms fill (widgets/drawn-frame.ts). A path is read
 * when it is straight lines (M, L, H, V, Z), as the maps' writer makes them; one with curves or arcs
 * says nothing.
 */

export type Point = readonly [number, number];
export interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

const num = (shape: VectorShape, key: string): number => Number(shape.attrs[key] ?? 0);

const numbersOf = (attr: string | undefined): number[] =>
    (attr ?? '')
        .split(/[\s,]+/)
        .filter(t => t !== '')
        .map(Number);

function pointsOf(attr: string | undefined): Point[] {
    const n = numbersOf(attr);
    const out: Point[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i] ?? 0, n[i + 1] ?? 0]);
    return out;
}

/* the point a drawing command (M, L, H or V; lower case: from where it is) moves to */
function moved(from: Point, cmd: string, [a, b]: Point): Point {
    const [x, y] = from;
    const letter = cmd.toUpperCase();
    const [dx, dy] = cmd === letter ? [0, 0] : [x, y];
    if (letter === 'H') return [dx + a, y];
    if (letter === 'V') return [x, dy + a];
    return [dx + a, dy + b];
}

/* the separate loops of a path of straight lines; null when it holds anything else */
function pathLoops(d: string): Point[][] | null {
    const loops: Point[][] = [];
    let loop: Point[] = [];
    let at: Point = [0, 0];
    for (const [, cmd = '', args = ''] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
        const letter = cmd.toUpperCase();
        if (letter === 'Z') {
            /* a closed loop leaves the pen where the loop began */
            at = loop[0] ?? at;
            continue;
        }
        const v = numbersOf(args);
        const step = letter === 'H' || letter === 'V' ? 1 : 2;
        if (!'MLHV'.includes(letter) || v.length === 0 || v.length % step !== 0) return null;
        if (letter === 'M') loops.push((loop = []));
        for (let i = 0; i < v.length; i += step) {
            at = moved(at, cmd, [v[i] ?? 0, v[i + 1] ?? 0]);
            loop.push(at);
        }
    }
    return loops;
}

/** The lines and loops of a shape made of corners; null for a path with a curve in it. */
export function loopsOf(shape: VectorShape): Point[][] | null {
    switch (shape.kind) {
        case 'rect': {
            const [x, y] = [num(shape, 'x'), num(shape, 'y')];
            const [right, bottom] = [x + num(shape, 'width'), y + num(shape, 'height')];
            return [
                [
                    [x, y],
                    [right, y],
                    [right, bottom],
                    [x, bottom],
                ],
            ];
        }
        case 'circle': {
            const [x, y, r] = [num(shape, 'cx'), num(shape, 'cy'), num(shape, 'r')];
            return [
                [
                    [x - r, y - r],
                    [x + r, y + r],
                ],
            ];
        }
        case 'line':
            return [
                [
                    [num(shape, 'x1'), num(shape, 'y1')],
                    [num(shape, 'x2'), num(shape, 'y2')],
                ],
            ];
        case 'polygon':
        case 'polyline':
            return [pointsOf(shape.attrs.points)];
        case 'path':
            return pathLoops(shape.attrs.d ?? '');
    }
}

/* how many times a loop goes round a point, and which way */
function turnsRound(loop: readonly Point[], u: number, v: number): number {
    let turns = 0;
    loop.forEach(([x1, y1], i) => {
        const [x2, y2] = loop[(i + 1) % loop.length] ?? [x1, y1];
        if (y1 > v === y2 > v) return;
        const crossing = x1 + ((v - y1) * (x2 - x1)) / (y2 - y1);
        if (u < crossing) turns += y2 > y1 ? 1 : -1;
    });
    return turns;
}

/** Whether a shape's fill covers (u, v), by the rule a browser fills and cuts by: each loop is
 * closed on its own, and one drawn the other way inside another is a hole. */
export function shapeCovers(shape: VectorShape, u: number, v: number): boolean {
    if (shape.kind === 'line' || shape.kind === 'polyline') return false;
    if (shape.kind === 'circle')
        return Math.hypot(u - num(shape, 'cx'), v - num(shape, 'cy')) <= num(shape, 'r');
    const loops = loopsOf(shape) ?? [];
    return loops.reduce((sum, loop) => sum + turnsRound(loop, u, v), 0) !== 0;
}

/** The box round every shape given; null with none, or where one can't be read. */
export function boxOf(shapes: readonly VectorShape[]): Box | null {
    const box: Box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const shape of shapes) {
        const loops = loopsOf(shape);
        if (loops === null) return null;
        for (const [x, y] of loops.flat()) {
            box.left = Math.min(box.left, x);
            box.right = Math.max(box.right, x);
            box.top = Math.min(box.top, y);
            box.bottom = Math.max(box.bottom, y);
        }
    }
    return Number.isFinite(box.left) && Number.isFinite(box.bottom) ? box : null;
}
