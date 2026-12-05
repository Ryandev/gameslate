/*
 * Floor geometry of one background: walkable polygons per room, the world → SVG transform, and
 * each room's outline traced on a coarse grid. Ported from the retired build-pd-registry.py; numbers that
 * Python held as floats are PyFloats so the emitted JSON matches byte for byte.
 */
import { pyFloat, pyRound, type PyFloat, type PyNum } from '../../shared/tools/py.js';
import type { Vertex } from './input.js';
import { PyPairSet } from './py-set.js';

/* Unwalkable flyby/skybox rooms that would shrink the floorplan 6-10x: ame 166 is the intro
 * flyby 18,000 units east of the tower, rit 1 the cloud skybox around Air Force One. */
const SKIP_ROOMS = new Set(['ame:166', 'rit:1']);
const MIN_FLOOR_NORMAL_Y = 0.42;
export const CHICAGO_BG = 'pete';

export interface FloorRoom {
    polys: Vertex[][];
    medY: number;
    minY: number;
    maxY: number;
    cx: number;
    cz: number;
}

export interface Bounds {
    xmin: number;
    xmax: number;
    zmin: number;
    zmax: number;
}

export type Point = readonly [PyNum, PyNum];

export interface RoomOutline {
    loops: Point[][];
    medY: number;
    minY: number;
    maxY: number;
    cx: PyFloat;
    cz: PyFloat;
}

export interface Transform {
    scale: PyFloat;
    tx: PyFloat;
    ty: PyFloat;
}

function isFloor(vs: Vertex[]): boolean {
    const [a, b, c] = vs;
    if (!a || !b || !c) return false;
    const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const [vx, vy, vz] = [c.x - a.x, c.y - a.y, c.z - a.z];
    const ny = uz * vx - ux * vz;
    const nlen = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    return nlen > 1e-3 && Math.abs(ny) / nlen > MIN_FLOOR_NORMAL_Y;
}

function toFloorRoom(polys: Vertex[][]): FloorRoom | undefined {
    const verts = polys.flat();
    if (verts.length === 0) return undefined;
    const ys = verts.map(v => v.y).sort((p, q) => p - q);
    const sum = (f: (v: Vertex) => number): number => verts.reduce((acc, v) => acc + f(v), 0);
    return {
        polys,
        medY: at(ys, Math.floor(ys.length / 2)),
        minY: at(ys, 0),
        maxY: at(ys, ys.length - 1),
        cx: sum(v => v.x) / verts.length,
        cz: sum(v => v.z) / verts.length,
    };
}

/** Walkable rooms by room number, plus the bounds of all their floor vertices. */
export function collectFloorRooms(
    bg: string,
    rooms: Array<[string, Vertex[][]]>,
): { floors: Map<number, FloorRoom>; bounds: Bounds } {
    const floors = new Map<number, FloorRoom>();
    const bounds = { xmin: Infinity, xmax: -Infinity, zmin: Infinity, zmax: -Infinity };
    rooms.forEach(([, polys], rnum) => {
        if (SKIP_ROOMS.has(`${bg}:${rnum}`)) return;
        const floor = toFloorRoom(polys.filter(vs => vs.length >= 3 && isFloor(vs)));
        if (!floor) return;
        floors.set(rnum, floor);
        for (const v of floor.polys.flat()) {
            bounds.xmin = Math.min(bounds.xmin, v.x);
            bounds.xmax = Math.max(bounds.xmax, v.x);
            bounds.zmin = Math.min(bounds.zmin, v.z);
            bounds.zmax = Math.max(bounds.zmax, v.z);
        }
    });
    if (floors.size === 0) throw new Error(`${bg}: no walkable floor polygons`);
    return { floors, bounds };
}

/** Grid cell ~ span / 75 keeps the SVG small on huge outdoor maps. Python's max(40.0, n) kept
 * the int n when larger, which decides whether outline coordinates print as ints. */
export function chooseCell(bg: string, b: Bounds): { size: number; isFloat: boolean } {
    if (bg === CHICAGO_BG) return { size: 80, isFloat: true };
    const span = Math.max(b.xmax - b.xmin, b.zmax - b.zmin, 100);
    const n = pyRound(span / 75);
    return n > 40 ? { size: n, isFloat: false } : { size: 40, isFloat: true };
}

/** Fits the floor bounds into the 1000×950 viewBox with 70px padding. */
export function chooseTransform(bg: string, b: Bounds): Transform {
    if (bg === CHICAGO_BG) return { scale: pyFloat(0.15), tx: pyFloat(400), ty: pyFloat(320) };
    const availW = 840;
    const availH = 790;
    const scale = pyRound(
        Math.min(availW / Math.max(b.xmax - b.xmin, 1), availH / Math.max(b.zmax - b.zmin, 1)),
        5,
    );
    const midX = 0.5 * (b.xmin + b.xmax);
    const midZ = 0.5 * (b.zmin + b.zmax);
    return {
        scale,
        tx: pyRound(500 - scale.value * midX, 2),
        ty: pyRound(495 - scale.value * midZ, 2),
    };
}

function coveredCells(polys: Vertex[][], cell: number): PyPairSet {
    const cells = new PyPairSet();
    for (const vs of polys) {
        const xs = vs.map(v => v.x);
        const zs = vs.map(v => v.z);
        const gx0 = Math.floor(Math.min(...xs) / cell);
        const gx1 = Math.floor(Math.max(...xs) / cell);
        const gz0 = Math.floor(Math.min(...zs) / cell);
        const gz1 = Math.floor(Math.max(...zs) / cell);
        for (let gx = gx0; gx <= gx1; gx++) {
            for (let gz = gz0; gz <= gz1; gz++) cells.add(gx, gz);
        }
    }
    return cells;
}

type GridPoint = readonly [number, number];
const key = (p: GridPoint): string => `${p[0]},${p[1]}`;

/** Directed boundary edges of the cell set, grouped by start corner in Python's dict order. */
function boundaryEdges(cells: PyPairSet): Map<string, GridPoint[]> {
    const edges = new Map<string, GridPoint[]>();
    for (const [gx, gz] of cells) {
        const sides: Array<[GridPoint, GridPoint, GridPoint]> = [
            [
                [gx, gz],
                [gx + 1, gz],
                [gx, gz - 1],
            ],
            [
                [gx + 1, gz],
                [gx + 1, gz + 1],
                [gx + 1, gz],
            ],
            [
                [gx + 1, gz + 1],
                [gx, gz + 1],
                [gx, gz + 1],
            ],
            [
                [gx, gz + 1],
                [gx, gz],
                [gx - 1, gz],
            ],
        ];
        for (const [p0, p1, nb] of sides) {
            if (cells.has(nb[0], nb[1])) continue;
            const list = edges.get(key(p0));
            if (list) list.push(p1);
            else edges.set(key(p0), [p1]);
        }
    }
    return edges;
}

function parseKey(k: string): GridPoint {
    const [x = '', z = ''] = k.split(',');
    return [Number(x), Number(z)];
}

/** Consumes edges from the first remaining corner until the walk returns to it. */
function walkLoop(edges: Map<string, GridPoint[]>): GridPoint[] {
    const [startKey] = edges.keys();
    if (startKey === undefined) throw new Error('walkLoop: no edges left');
    const loop: GridPoint[] = [parseKey(startKey)];
    let cur = startKey;
    for (let list = edges.get(cur); list; list = edges.get(cur)) {
        const next = list.pop();
        if (next === undefined) break;
        if (list.length === 0) edges.delete(cur);
        if (key(next) === startKey) break;
        loop.push(next);
        cur = key(next);
    }
    return loop;
}

function dropCollinear(loop: GridPoint[], toCoord: (g: number) => PyNum): Point[] {
    const out: Point[] = [];
    loop.forEach((cur, i) => {
        const prev = at(loop, (i - 1 + loop.length) % loop.length);
        const next = at(loop, (i + 1) % loop.length);
        const turns =
            (cur[0] - prev[0]) * (next[1] - cur[1]) !== (cur[1] - prev[1]) * (next[0] - cur[0]);
        if (turns) out.push([toCoord(cur[0]), toCoord(cur[1])]);
    });
    return out;
}

/** Outlines of the grid cells a room's floor polygons cover, corners in world units. */
export function traceOutlines(
    polys: Vertex[][],
    cell: { size: number; isFloat: boolean },
): Point[][] {
    const edges = boundaryEdges(coveredCells(polys, cell.size));
    const toCoord = (g: number): PyNum => (cell.isFloat ? pyFloat(g * cell.size) : g * cell.size);
    const loops: Point[][] = [];
    while (edges.size > 0) {
        const simple = dropCollinear(walkLoop(edges), toCoord);
        if (simple.length >= 3) loops.push(simple);
    }
    return loops;
}

export function at<T>(arr: readonly T[], i: number): T {
    const v = arr[i];
    if (v === undefined) throw new Error(`index ${i} out of range (${arr.length})`);
    return v;
}
