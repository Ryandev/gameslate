import { num, pyFloat, pyRound } from '../../shared/tools/py.js';
import type { PyNum } from '../../shared/tools/py.js';
import { inBounds, toU, toV } from './affine.js';
import type { Affine } from './affine.js';
import type { RoomEntry } from './layers.js';
import { at, maxBy, minBy } from './seq.js';

/*
 * Every layer carries three calibration landmarks spread as widely as possible over the canvas,
 * so the client can recover the world → map transform from the pins alone.
 */

export interface CalibrationPoint {
    x: PyNum;
    y: PyNum;
    z: PyNum;
    label: string;
}

export interface CalibrationLandmark {
    id: string;
    label: string;
    world: PyNum[];
    kind: 'calibration';
    spoilerFree: false;
}

type Triple = [CalibrationPoint, CalibrationPoint, CalibrationPoint];

/** Below this triangle area (px²) a candidate set is too degenerate to calibrate from. */
const ROOM_CENTRE_MIN_AREA = 350.0;
const SECTOR_MIN_AREA = 250.0;
/** Below this u spread (px), pick the extremes along z instead of x. */
const MIN_U_SPREAD = 15;

/**
 * The extremes along x (or z when x barely varies on screen) plus the candidate making the
 * largest triangle with them. Ties keep the first candidate, as Python's min/max/> do.
 */
export function bestTriple(
    affine: Affine,
    cands: readonly CalibrationPoint[],
): { triple: Triple; area: number } | undefined {
    if (cands.length < 3) return undefined;
    let c0 = minBy(cands, p => num(p.x));
    let c1 = maxBy(cands, p => num(p.x));
    if (Math.abs(affine.scale * (num(c1.x) - num(c0.x))) < MIN_U_SPREAD) {
        c0 = minBy(cands, p => num(p.z));
        c1 = maxBy(cands, p => num(p.z));
    }
    const [u0, v0] = [toU(affine, num(c0.x)), toV(affine, num(c0.z))];
    const [u1, v1] = [toU(affine, num(c1.x)), toV(affine, num(c1.z))];
    let best = at(cands, 0);
    let bestArea = -1.0;
    for (const c of cands) {
        const uc = toU(affine, num(c.x));
        const vc = toV(affine, num(c.z));
        const area = 0.5 * Math.abs((u1 - u0) * (vc - v0) - (uc - u0) * (v1 - v0));
        if (area > bestArea) [best, bestArea] = [c, area];
    }
    return { triple: [c0, c1, best], area: bestArea };
}

function sectorPoints(affine: Affine, rooms: readonly RoomEntry[]): CalibrationPoint[] {
    const out: CalibrationPoint[] = [];
    for (const [r, room] of rooms) {
        for (const [vx, vz] of room.loops.flat()) {
            if (inBounds(affine, num(vx), num(vz))) {
                out.push({ x: vx, y: room.med_y, z: vz, label: `Sector R${r}` });
            }
        }
    }
    return out;
}

function fixedTriple(affine: Affine, refY: PyNum): Triple {
    const { scale, tx, ty } = affine;
    const point = (u: number, v: number, label: string): CalibrationPoint => ({
        x: pyFloat((u - tx) / scale),
        y: refY,
        z: pyFloat((v - ty) / scale),
        label,
    });
    return [
        point(350.0, 350.0, 'Sector A'),
        point(650.0, 350.0, 'Sector B'),
        point(500.0, 650.0, 'Sector C'),
    ];
}

export interface CalibrationInput {
    affine: Affine;
    layerRooms: readonly number[];
    /** Every room of the scene, in scene order. */
    rooms: readonly RoomEntry[];
    /** Median height of the lowest room, if any. */
    refY: PyNum;
}

/** Room centres, then this layer's floor vertices, then any room's, then a fixed triangle. */
export function pickCalibrationTriple({
    affine,
    layerRooms,
    rooms,
    refY,
}: CalibrationInput): Triple {
    const byId = new Map(rooms);
    const layerEntries = layerRooms.flatMap((r): RoomEntry[] => {
        const room = byId.get(r);
        return room ? [[r, room]] : [];
    });
    const pts: CalibrationPoint[] = layerEntries
        .filter(([, room]) => inBounds(affine, num(room.cx), num(room.cz)))
        .map(([r, room]) => ({ x: room.cx, y: room.med_y, z: room.cz, label: `Room ${r}` }));
    let found = bestTriple(affine, pts);
    if (!found || found.area < ROOM_CENTRE_MIN_AREA) {
        pts.push(...sectorPoints(affine, layerEntries));
        found = bestTriple(affine, pts);
    }
    if (!found || found.area < SECTOR_MIN_AREA) {
        pts.push(...sectorPoints(affine, rooms));
        found = bestTriple(affine, pts);
    }
    if (!found || found.area < SECTOR_MIN_AREA) return fixedTriple(affine, refY);
    return found.triple;
}

/** round(v, 1), which leaves a Python int as an int. */
const round1 = (v: PyNum): PyNum => (typeof v === 'number' ? v : pyRound(v, 1));

export const calibrationLandmarks = (triple: Triple): CalibrationLandmark[] =>
    triple.map((p, i) => ({
        id: `ref_${i}`,
        label: p.label,
        world: [round1(p.x), round1(p.y), round1(p.z)],
        kind: 'calibration',
        spoilerFree: false,
    }));
