import { guard } from './guard.js';

/*
 * A map's heights (MAP-65 to MAP-77, #291): the ground's triangles and the walls of a drawing, in
 * the drawing's units, so the app can shade the ground by its height relative to the player. A
 * plugin's bytes, so hostile: `heightsProblem` is the one check, run by the asset writer, by
 * `isValidAssetOutput` and again by the app before it draws.
 *
 * Little-endian. Header (16 bytes): magic "GSHT", version 1 (u32), triangle count (u32), wall
 * count (u32). Then each triangle as 3 corners of x, y, height (9 float32, 36 bytes), then each
 * wall as x1, y1, x2, y2, bottom, top (6 float32, 24 bytes).
 */

export const HEIGHTS_MAGIC = 'GSHT';
export const HEIGHTS_VERSION = 1;
export const HEIGHTS_HEADER_BYTES = 16;
export const HEIGHTS_TRIANGLE_FLOATS = 9;
export const HEIGHTS_WALL_FLOATS = 6;
const FLOAT_BYTES = 4;
export const HEIGHTS_MAX_TRIANGLES = 100_000;
export const HEIGHTS_MAX_WALLS = 100_000;
/** the largest size of any number: keeps a difference of two heights finite in float32 */
export const HEIGHTS_MAX_ABS = 1e9;

/** the largest heights file: the header and the most triangles and walls */
export const HEIGHTS_MAX_BYTES =
    HEIGHTS_HEADER_BYTES +
    (HEIGHTS_MAX_TRIANGLES * HEIGHTS_TRIANGLE_FLOATS + HEIGHTS_MAX_WALLS * HEIGHTS_WALL_FLOATS) *
        FLOAT_BYTES;

/** The file a drawing's heights are written to, beside its SVG. */
export const heightsFile = (id: string): string => `maps/${id}.heights.bin`;

/** Why bytes aren't a heights file, or null. Reads nothing past what the exact length allows. */
export function heightsProblem(data: Uint8Array): string | null {
    if (data.length < HEIGHTS_HEADER_BYTES) return 'shorter than a heights header';
    /* by loop, not a spread: plugin code runs it in the sandbox, which bounds spread calls */
    const magic = Array.from(data.subarray(0, 4), b => String.fromCharCode(b)).join('');
    if (magic !== HEIGHTS_MAGIC) return 'not heights data';
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (view.getUint32(4, true) !== HEIGHTS_VERSION) return 'not heights version 1';
    const triangles = view.getUint32(8, true);
    const walls = view.getUint32(12, true);
    if (triangles > HEIGHTS_MAX_TRIANGLES) return `more than ${HEIGHTS_MAX_TRIANGLES} triangles`;
    if (walls > HEIGHTS_MAX_WALLS) return `more than ${HEIGHTS_MAX_WALLS} walls`;
    const floats = triangles * HEIGHTS_TRIANGLE_FLOATS + walls * HEIGHTS_WALL_FLOATS;
    if (data.length !== HEIGHTS_HEADER_BYTES + floats * FLOAT_BYTES) {
        return `length doesn't match its ${triangles} triangles and ${walls} walls`;
    }
    const wallsAt = triangles * HEIGHTS_TRIANGLE_FLOATS;
    for (let i = 0; i < floats; i++) {
        const n = view.getFloat32(HEIGHTS_HEADER_BYTES + i * FLOAT_BYTES, true);
        if (!(Math.abs(n) <= HEIGHTS_MAX_ABS)) {
            const where =
                i < wallsAt
                    ? `triangle ${Math.floor(i / HEIGHTS_TRIANGLE_FLOATS)}`
                    : `wall ${Math.floor((i - wallsAt) / HEIGHTS_WALL_FLOATS)}`;
            return `${where} has a number that isn't finite or is over ${HEIGHTS_MAX_ABS}`;
        }
    }
    for (let w = 0; w < walls; w++) {
        const at = HEIGHTS_HEADER_BYTES + (wallsAt + w * HEIGHTS_WALL_FLOATS) * FLOAT_BYTES;
        if (view.getFloat32(at + 16, true) > view.getFloat32(at + 20, true))
            return `wall ${w}: bottom is above its top`;
    }
    return null;
}

export interface HeightsData {
    /** 9 numbers a triangle: x, y, height of each corner */
    triangles: Float32Array;
    /** 6 numbers a wall: x1, y1, x2, y2, bottom, top */
    walls: Float32Array;
}

function floatsOf(view: DataView, from: number, count: number): Float32Array {
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = view.getFloat32(from + i * FLOAT_BYTES, true);
    return out;
}

/** The triangles and walls of a heights file; throws the problem when it isn't one. */
export function decodeHeights(data: Uint8Array): HeightsData {
    const problem = heightsProblem(data);
    guard(problem === null, () => `heights: ${problem}`);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const triangles = view.getUint32(8, true) * HEIGHTS_TRIANGLE_FLOATS;
    const walls = view.getUint32(12, true) * HEIGHTS_WALL_FLOATS;
    return {
        triangles: floatsOf(view, HEIGHTS_HEADER_BYTES, triangles),
        walls: floatsOf(view, HEIGHTS_HEADER_BYTES + triangles * FLOAT_BYTES, walls),
    };
}

/** A heights file from triangles (9 numbers each) and walls (6 each), for plugins and tests. */
export function encodeHeights(o: {
    triangles: readonly (readonly number[])[];
    walls: readonly (readonly number[])[];
}): Uint8Array {
    o.triangles.forEach((t, i) =>
        guard(t.length === HEIGHTS_TRIANGLE_FLOATS, `triangle ${i} needs 9 numbers`),
    );
    o.walls.forEach((w, i) => guard(w.length === HEIGHTS_WALL_FLOATS, `wall ${i} needs 6 numbers`));
    const floats =
        o.triangles.length * HEIGHTS_TRIANGLE_FLOATS + o.walls.length * HEIGHTS_WALL_FLOATS;
    const out = new Uint8Array(HEIGHTS_HEADER_BYTES + floats * FLOAT_BYTES);
    out.set(Array.from(HEIGHTS_MAGIC, c => c.charCodeAt(0)));
    const view = new DataView(out.buffer);
    view.setUint32(4, HEIGHTS_VERSION, true);
    view.setUint32(8, o.triangles.length, true);
    view.setUint32(12, o.walls.length, true);
    let at = HEIGHTS_HEADER_BYTES;
    for (const n of [...o.triangles, ...o.walls].flat()) {
        view.setFloat32(at, n, true);
        at += FLOAT_BYTES;
    }
    return out;
}
