import { pyRound } from '../../shared/tools/py.js';
import type { PyFloat } from '../../shared/tools/py.js';
import type { StoryPin } from './data/stages.js';
import type { Room } from './geometry.js';
import { inBounds, toU, toV } from './projection.js';
import type { Projection } from './projection.js';
import { maxBy, minBy } from '../../shared/tools/py-math.js';

interface Candidate {
    x: number;
    y: number;
    z: number;
    label: string;
}

type Triple = readonly [Candidate, Candidate, Candidate];

export interface CalibrationLandmark {
    id: string;
    label: string;
    world: PyFloat[];
    kind: 'calibration';
    spoilerFree: false;
}

export interface PinLandmark {
    id: string;
    label: string;
    world: PyFloat[];
    kind: StoryPin['kind'];
    requiresObjective: string;
    spoilerFree: false;
}

export type Landmark = CalibrationLandmark | PinLandmark;

/* A calibration triangle smaller than this (px²) is too thin to solve the affine reliably. */
const MIN_TRIANGLE_AREA_PX2 = 400.0;
/* Below this spread on x (px), the extremes are taken along z instead. */
const MIN_SPREAD_PX = 20.0;
const PIN_MARGIN_PX = 20.0;

const worldOf = (x: number, y: number, z: number): PyFloat[] => [
    pyRound(x, 2),
    pyRound(y, 2),
    pyRound(z, 2),
];

/* The two extreme candidates plus the one spanning the largest triangle with them. */
function bestTriple(proj: Projection, cands: readonly Candidate[]): { tri?: Triple; area: number } {
    if (cands.length < 3) return { area: 0.0 };
    let c0 = minBy(cands, p => p.x);
    let c1 = maxBy(cands, p => p.x);
    if (Math.abs(proj.scale * (c1.x - c0.x)) < MIN_SPREAD_PX) {
        c0 = minBy(cands, p => p.z);
        c1 = maxBy(cands, p => p.z);
    }
    const [u0, v0, u1, v1] = [toU(proj, c0.x), toV(proj, c0.z), toU(proj, c1.x), toV(proj, c1.z)];
    let best: Candidate | undefined;
    let bestArea = -1.0;
    for (const c of cands) {
        const [uc, vc] = [toU(proj, c.x), toV(proj, c.z)];
        const area = 0.5 * Math.abs((u1 - u0) * (vc - v0) - (uc - u0) * (v1 - v0));
        if (area > bestArea) {
            bestArea = area;
            best = c;
        }
    }
    return best ? { tri: [c0, c1, best], area: bestArea } : { area: bestArea };
}

function pushLoopVertices(proj: Projection, id: number, room: Room, pts: Candidate[]): void {
    for (const loop of room.loops) {
        for (const [x, z] of loop) {
            if (inBounds(proj, x, z)) pts.push({ x, y: room.medY, z, label: `Sector S${id}` });
        }
    }
}

function findCalibrationTriple(
    proj: Projection,
    rooms: Map<number, Room>,
    rIds: readonly number[],
): Triple {
    const pts: Candidate[] = [];
    for (const r of rIds) {
        const room = rooms.get(r);
        if (room && inBounds(proj, room.cx, room.cz)) {
            pts.push({ x: room.cx, y: room.medY, z: room.cz, label: `Section S${r}` });
        }
    }
    let { tri, area } = bestTriple(proj, pts);
    if (tri === undefined || area < MIN_TRIANGLE_AREA_PX2) {
        for (const r of rIds) {
            const room = rooms.get(r);
            if (room) pushLoopVertices(proj, r, room, pts);
        }
        ({ tri, area } = bestTriple(proj, pts));
    }
    if (tri === undefined) {
        for (const [r, room] of rooms) pushLoopVertices(proj, r, room, pts);
        ({ tri } = bestTriple(proj, pts));
    }
    if (tri === undefined) throw new Error('No calibration landmarks in bounds');
    return tri;
}

/** Three spread-out section points the client uses to calibrate the floorplan affine. */
export function pickCalibrationLandmarks(
    proj: Projection,
    rooms: Map<number, Room>,
    rIds: readonly number[],
): Landmark[] {
    return findCalibrationTriple(proj, rooms, rIds).map((p, i): Landmark => ({
        id: `ref_${i}`,
        label: p.label,
        world: worldOf(p.x, p.y, p.z),
        kind: 'calibration',
        spoilerFree: false,
    }));
}

export interface FloorBand {
    slug: string;
    yLo: number;
    yHi: number;
}

/* The band containing y, else the nearest band edge; ties go to the first band. */
function floorForY(bands: readonly FloorBand[], y: number): FloorBand {
    return minBy(bands, b =>
        b.yLo <= y && y < b.yHi ? 0.0 : Math.min(Math.abs(y - b.yLo), Math.abs(y - b.yHi)),
    );
}

/** Story pins that fall on this floor and inside the drawable area. */
export function pinLandmarksForFloor(
    proj: Projection,
    pins: readonly StoryPin[],
    bands: readonly FloorBand[],
    slug: string,
): Landmark[] {
    const out: Landmark[] = [];
    for (const pin of pins) {
        const [wx, wy, wz] = pin.world;
        if (!inBounds(proj, wx, wz, PIN_MARGIN_PX)) continue;
        if (floorForY(bands, wy).slug !== slug) continue;
        out.push({
            id: pin.id,
            label: pin.label,
            world: worldOf(wx, wy, wz),
            kind: pin.kind,
            requiresObjective: pin.requiresObjective,
            spoilerFree: false,
        });
    }
    return out;
}
