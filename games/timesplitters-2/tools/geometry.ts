import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { num, pyRound } from '../../shared/tools/py.js';
import { extractLoopsFromTris } from './loops.js';
import type { Point, Triangle2d } from './loops.js';
import { readP8ck, readPadNodes, readXbrSections } from './pak.js';
import type { Vec3, XbrVertex } from './pak.js';
import { pyMax, pyMin } from '../../shared/tools/py-math.js';

/** One rendered section; numbers are already rounded to cm like the original's floats. */
export interface Room {
    loops: Point[][];
    medY: number;
    minY: number;
    maxY: number;
    cx: number;
    cz: number;
}

export interface LevelGeometry {
    bounds: readonly [number, number, number, number];
    rooms: Map<number, Room>;
    allRooms: number[];
}

interface Envelope {
    lo: Vec3;
    hi: Vec3;
}

/* Margins around the pathing nodes: walkable geometry outside is skybox scenery. */
const PAD_MARGIN_XZ_M = 24.0;
const PAD_MARGIN_BELOW_M = 18.0;
const PAD_MARGIN_ABOVE_M = 22.0;
const VERTEX_NO_TRI_FLAG = 0x80;
const MIN_FLOOR_NORMAL_Y = 0.48;
const MIN_NORMAL_LENGTH = 1e-4;

function padEnvelope(nodes: readonly Vec3[]): Envelope {
    const xs = nodes.map(n => n.x);
    const ys = nodes.map(n => n.y);
    const zs = nodes.map(n => n.z);
    return {
        lo: {
            x: pyMin(xs) - PAD_MARGIN_XZ_M,
            y: pyMin(ys) - PAD_MARGIN_BELOW_M,
            z: pyMin(zs) - PAD_MARGIN_XZ_M,
        },
        hi: {
            x: pyMax(xs) + PAD_MARGIN_XZ_M,
            y: pyMax(ys) + PAD_MARGIN_ABOVE_M,
            z: pyMax(zs) + PAD_MARGIN_XZ_M,
        },
    };
}

function insideEnvelope(env: Envelope, a: Vec3, b: Vec3, c: Vec3): boolean {
    const cx = (a.x + b.x + c.x) / 3.0;
    const cy = (a.y + b.y + c.y) / 3.0;
    const cz = (a.z + b.z + c.z) / 3.0;
    return (
        env.lo.x <= cx &&
        cx <= env.hi.x &&
        env.lo.y <= cy &&
        cy <= env.hi.y &&
        env.lo.z <= cz &&
        cz <= env.hi.z
    );
}

function isFloor(p0: Vec3, p1: Vec3, p2: Vec3): boolean {
    const [ux, uy, uz] = [p1.x - p0.x, p1.y - p0.y, p1.z - p0.z];
    const [vx, vy, vz] = [p2.x - p0.x, p2.y - p0.y, p2.z - p0.z];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const ln = Math.sqrt(nx * nx + ny * ny + nz * nz);
    return ln > MIN_NORMAL_LENGTH && Math.abs(ny / ln) >= MIN_FLOOR_NORMAL_Y;
}

interface FloorTris {
    tris: Triangle2d[];
    ys: number[];
}

function collectFloorTris(meshes: readonly XbrVertex[][], env: Envelope): FloorTris {
    const out: FloorTris = { tris: [], ys: [] };
    for (const verts of meshes) {
        for (let k = 2; k < verts.length; k++) {
            const [p0, p1, p2] = [verts[k - 2], verts[k - 1], verts[k]];
            if (p0 === undefined || p1 === undefined || p2 === undefined)
                throw new Error('unreachable');
            if ((p2.flags & VERTEX_NO_TRI_FLAG) !== 0) continue;
            if (!insideEnvelope(env, p0, p1, p2) || !isFloor(p0, p1, p2)) continue;
            out.tris.push([
                [p0.x, p0.z],
                [p1.x, p1.z],
                [p2.x, p2.z],
            ]);
            out.ys.push(p0.y, p1.y, p2.y);
        }
    }
    return out;
}

const round2 = (x: number): number => num(pyRound(x, 2));

function roomFromLoops(loops: Point[][], ys: number[]): Room {
    const sorted = [...ys].sort((a, b) => a - b);
    const rxs = loops.flatMap(lp => lp.map(([x]) => x));
    const rzs = loops.flatMap(lp => lp.map(([, z]) => z));
    return {
        loops,
        medY: round2(sorted[Math.floor(sorted.length / 2)] ?? NaN),
        minY: round2(sorted[0] ?? NaN),
        maxY: round2(sorted[sorted.length - 1] ?? NaN),
        cx: round2(0.5 * (pyMin(rxs) + pyMax(rxs))),
        cz: round2(0.5 * (pyMin(rzs) + pyMax(rzs))),
    };
}

function getFile(files: Map<string, Buffer>, name: string): Buffer {
    const f = files.get(name);
    if (f === undefined) throw new Error(`Missing ${name} in pak`);
    return f;
}

/** Floor outlines per section of one Story level, read from the player's pak. */
export function extractStoryLevelGeometry(paksDir: string, levelId: number): LevelGeometry {
    const pakPath = join(paksDir, `_gs_tmp_l_${levelId}_ST.pak`);
    const files = readP8ck(readFileSync(pakPath), pakPath);
    const xbr = getFile(files, `bg/level${levelId}/level${levelId}.xbr`);
    const env = padEnvelope(readPadNodes(getFile(files, `pad/data/level${levelId}.raw`)));

    const rooms = new Map<number, Room>();
    const allRooms: number[] = [];
    const allX: number[] = [];
    const allZ: number[] = [];
    for (const section of readXbrSections(xbr)) {
        allRooms.push(section.id);
        const { tris, ys } = collectFloorTris(section.meshes, env);
        const loops = extractLoopsFromTris(tris);
        if (loops.length === 0 || ys.length === 0) continue;
        const room = roomFromLoops(loops, ys);
        for (const lp of loops) for (const [x] of lp) allX.push(x);
        for (const lp of loops) for (const [, z] of lp) allZ.push(z);
        rooms.set(section.id, room);
    }
    return { bounds: [pyMin(allX), pyMax(allX), pyMin(allZ), pyMax(allZ)], rooms, allRooms };
}
