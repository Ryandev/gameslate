/*
 * Calibration landmarks for a layer: three well-separated, non-collinear points inside the
 * viewBox (the app fits its affine from them), plus the entry pad when it is on the layer.
 */
import { num, pyRound, PyFloat, type PyNum } from '../../shared/tools/py.js';
import type { Background } from './background.js';
import type { Transform } from './geometry.js';

export interface Landmark {
    id: string;
    label: string;
    world: readonly PyNum[];
    kind: string;
    requiresObjective?: string;
    spoilerFree?: boolean;
}

export type Vec3 = readonly [PyNum, PyNum, PyNum];

interface Candidate {
    x: PyNum;
    y: PyNum;
    z: PyNum;
    label: string;
}

const CALIBRATION_MARGIN = 30;
export const PIN_MARGIN = 22;
const MIN_SPREAD_PX = 15;
const MIN_TRIANGLE_AREA_PX = 400;

/** round(v, 1), which in Python leaves an int an int. */
export function roundWorld(pos: Vec3): Vec3 {
    const round1 = (v: PyNum): PyNum => (v instanceof PyFloat ? pyRound(v, 1) : v);
    return [round1(pos[0]), round1(pos[1]), round1(pos[2])];
}

export function inViewBox(t: Transform, wx: PyNum, wz: PyNum, margin: number): boolean {
    const u = t.scale.value * num(wx) + t.tx.value;
    const v = t.scale.value * num(wz) + t.ty.value;
    return margin < u && u < 1000 - margin && margin < v && v < 950 - margin;
}

/* Python's min()/max() with a key keep the first of equal elements. */
function extreme<T>(
    items: T[],
    key: (item: T) => number,
    better: (a: number, b: number) => boolean,
): T {
    let best = items[0];
    if (best === undefined) throw new Error('extreme: empty list');
    for (const item of items) if (better(key(item), key(best))) best = item;
    return best;
}

const lower = (a: number, b: number): boolean => a < b;
const higher = (a: number, b: number): boolean => a > b;

function findBestTriple(
    t: Transform,
    cands: Candidate[],
): { triple: Candidate[]; area: number } | undefined {
    if (cands.length < 3) return undefined;
    const s = t.scale.value;
    let c0 = extreme(cands, p => num(p.x), lower);
    let c1 = extreme(cands, p => num(p.x), higher);
    if (Math.abs(s * (num(c1.x) - num(c0.x))) < MIN_SPREAD_PX) {
        c0 = extreme(cands, p => num(p.z), lower);
        c1 = extreme(cands, p => num(p.z), higher);
    }
    const uv = (p: Candidate): [number, number] => [
        s * num(p.x) + t.tx.value,
        s * num(p.z) + t.ty.value,
    ];
    const [u0, v0] = uv(c0);
    const [u1, v1] = uv(c1);
    let best = c0;
    let area = -1;
    for (const cand of cands) {
        const [uc, vc] = uv(cand);
        const candArea = 0.5 * Math.abs((u1 - u0) * (vc - v0) - (uc - u0) * (v1 - v0));
        if (candArea > area) {
            area = candArea;
            best = cand;
        }
    }
    return { triple: [c0, c1, best], area };
}

function roomCentres(bgi: Background, rooms: number[]): Candidate[] {
    return rooms.flatMap(r => {
        const o = bgi.outlines.get(r);
        if (!o || !inViewBox(bgi.transform, o.cx, o.cz, CALIBRATION_MARGIN)) return [];
        return [{ x: o.cx, y: o.medY, z: o.cz, label: `Sector R${r}` }];
    });
}

/* Rooms stacked around a central shaft have nearly coincident centres; their corners spread. */
function roomCorners(bgi: Background, rooms: number[]): Candidate[] {
    return rooms.flatMap(r => {
        const o = bgi.outlines.get(r);
        if (!o) return [];
        return o.loops.flatMap(loop =>
            loop
                .filter(([x, z]) => inViewBox(bgi.transform, x, z, CALIBRATION_MARGIN))
                .map(([x, z]) => ({ x, y: o.medY, z, label: `Corner R${r}` })),
        );
    });
}

function calibrationPoints(bgi: Background, rooms: number[]): Candidate[] {
    const pts = roomCentres(bgi, rooms);
    let best = findBestTriple(bgi.transform, pts);
    if (best === undefined || best.area < MIN_TRIANGLE_AREA_PX) {
        pts.push(...roomCorners(bgi, rooms));
        best = findBestTriple(bgi.transform, pts);
    }
    if (best) return best.triple;
    const first = pts[0];
    if (!first) throw new Error('no calibration candidates on layer');
    return [first, first, first];
}

export function pickLandmarks(
    bgi: Background,
    rooms: number[],
    spawn: Vec3 | undefined,
): Landmark[] {
    const landmarks: Landmark[] = calibrationPoints(bgi, rooms).map((p, idx) => ({
        id: `ref_${idx}`,
        label: p.label,
        world: roundWorld([p.x, p.y, p.z]),
        kind: 'calibration',
        spoilerFree: false,
    }));
    if (spawn && inViewBox(bgi.transform, spawn[0], spawn[2], PIN_MARGIN)) {
        landmarks.push({
            id: 'entry_spawn',
            label: 'Entry Point',
            world: roundWorld(spawn),
            kind: 'entry',
            spoilerFree: true,
        });
    }
    return landmarks;
}
