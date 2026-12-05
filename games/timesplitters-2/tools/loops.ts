import { num, pyRound } from '../../shared/tools/py.js';
import { pyHypot } from '../../shared/tools/py-math.js';

export type Point = readonly [number, number];
export type Triangle2d = readonly [Point, Point, Point];

const MIN_SEGMENT_M = 1e-4;
const SIMPLIFY_TOLERANCE_M = 0.14;
/* 0.05 m grid snap so edges shared between triangle strips cancel cleanly. */
const SNAP_PER_M = 20.0;
const MIN_LOOP_AREA_M2 = 0.45;
const MAX_RING_STEPS = 4000;

/* Python's i % m for a possibly negative i. */
const wrap = (i: number, m: number): number => ((i % m) + m) % m;

function isRedundant(a: Point, b: Point, c: Point, tol: number): 'drop' | 'keep' {
    const [ax, az] = a;
    const [bx, bz] = b;
    const [cx, cz] = c;
    const dx = cx - ax;
    const dz = cz - az;
    const segLen = pyHypot(dx, dz);
    if (segLen < MIN_SEGMENT_M) return 'drop';
    const perp = Math.abs(dx * (az - bz) - (ax - bx) * dz) / segLen;
    const detour = pyHypot(bx - ax, bz - az) + pyHypot(cx - bx, cz - bz);
    return perp < tol && detour < segLen + tol * 0.5 ? 'drop' : 'keep';
}

/** Drops near-collinear and duplicate vertices until a pass changes nothing. */
export function simplifyLoop(pts: readonly Point[], tol = SIMPLIFY_TOLERANCE_M): readonly Point[] {
    if (pts.length <= 4) return pts;
    let changed = true;
    let cur = [...pts];
    while (changed && cur.length > 3) {
        changed = false;
        const next: Point[] = [];
        const m = cur.length;
        for (let i = 0; i < m; i++) {
            const a = cur[wrap(i - 1, m)];
            const b = cur[i];
            const c = cur[wrap(i + 1, m)];
            if (a === undefined || b === undefined || c === undefined)
                throw new Error('unreachable');
            if (isRedundant(a, b, c, tol) === 'drop') changed = true;
            else next.push(b);
        }
        if (next.length < 3) break;
        cur = next;
    }
    return cur;
}

interface Edge {
    from: Point;
    to: Point;
    count: number;
}

const pointKey = ([x, z]: Point): string => `${x},${z}`;
const edgeKey = (u: Point, v: Point): string => `${pointKey(u)}|${pointKey(v)}`;
const snap = ([x, z]: Point): Point => [pyRound(x * SNAP_PER_M), pyRound(z * SNAP_PER_M)];

/* Counter of directed, counter-clockwise edges on the snap grid, in first-seen order. */
function countEdges(tris: readonly Triangle2d[]): Map<string, Edge> {
    const edges = new Map<string, Edge>();
    const add = (from: Point, to: Point): void => {
        const key = edgeKey(from, to);
        const e = edges.get(key);
        if (e) e.count += 1;
        else edges.set(key, { from, to, count: 1 });
    };
    for (const tri of tris) {
        const p0 = snap(tri[0]);
        let p1 = snap(tri[1]);
        let p2 = snap(tri[2]);
        const area2 = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
        if (Math.abs(area2) < 2) continue;
        if (area2 < 0) [p1, p2] = [p2, p1];
        add(p0, p1);
        add(p1, p2);
        add(p2, p0);
    }
    return edges;
}

interface Node {
    point: Point;
    next: Point[];
}

/* Boundary edges (not cancelled by an opposite twin) as an adjacency list. */
function boundaryAdjacency(edges: Map<string, Edge>): Map<string, Node> {
    const adj = new Map<string, Node>();
    for (const { from, to, count } of edges.values()) {
        const rem = count - (edges.get(edgeKey(to, from))?.count ?? 0);
        if (rem <= 0) continue;
        const key = pointKey(from);
        const node = adj.get(key) ?? { point: from, next: [] };
        adj.set(key, node);
        for (let i = 0; i < rem; i++) node.next.push(to);
    }
    return adj;
}

function walkRing(adj: Map<string, Node>, start: Node): Point[] | undefined {
    const ring: Point[] = [start.point];
    const startKey = pointKey(start.point);
    let curr = start.next.pop();
    let guard = 0;
    while (curr !== undefined && pointKey(curr) !== startKey && guard < MAX_RING_STEPS) {
        const node = adj.get(pointKey(curr));
        if (node === undefined || node.next.length === 0) break;
        ring.push(curr);
        curr = node.next.pop();
        guard += 1;
    }
    const closed = curr !== undefined && pointKey(curr) === startKey;
    return closed && ring.length >= 3 ? ring : undefined;
}

function shoelaceArea(pts: readonly Point[]): number {
    let a2 = 0.0;
    for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i] ?? [0, 0];
        const [x2, z2] = pts[(i + 1) % pts.length] ?? [0, 0];
        a2 += x1 * z2 - x2 * z1;
    }
    return 0.5 * Math.abs(a2);
}

const round2 = (x: number): number => num(pyRound(x, 2));

/** Outline loops (metres, rounded to cm) of the union of floor triangles. */
export function extractLoopsFromTris(tris: readonly Triangle2d[]): Point[][] {
    const adj = boundaryAdjacency(countEdges(tris));
    const loops: Point[][] = [];
    for (const start of [...adj.values()]) {
        while (start.next.length > 0) {
            const ring = walkRing(adj, start);
            if (ring === undefined) continue;
            const fpts = simplifyLoop(
                ring.map(([ix, iz]): Point => [ix / SNAP_PER_M, iz / SNAP_PER_M]),
            );
            if (fpts.length >= 3 && shoelaceArea(fpts) >= MIN_LOOP_AREA_M2) {
                loops.push(fpts.map(([x, z]): Point => [round2(x), round2(z)]));
            }
        }
    }
    return loops;
}
