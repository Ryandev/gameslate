import { CELL_ID_PATTERN } from './cell-id.js';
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
 *
 * Version 2 (#367, MAP-109): version 1 with the cell of each triangle and each wall, so a map that
 * hides cells (MAP-19) can leave out those of a room not shown. The header is 20 bytes: a u32 at
 * 16 is the number of cell names N. After the walls come a u16 a triangle and a u16 a wall (0 for
 * no cell, k for the kth name), then the N names, each a byte count (1 to 64) and that many
 * bytes, a cell id as MAP-19's drawings tag shapes with. A core that knows only version 1 refuses
 * the file ("not heights version 1", MAP-72) and draws the SVG, as it does for any plan it can't
 * shade.
 */

export const HEIGHTS_MAGIC = 'GSHT';
export const HEIGHTS_VERSION = 1;
/** the version that names the cell of each triangle and wall (MAP-109) */
export const HEIGHTS_CELLS_VERSION = 2;
export const HEIGHTS_HEADER_BYTES = 16;
export const HEIGHTS_CELLS_HEADER_BYTES = 20;
export const HEIGHTS_TRIANGLE_FLOATS = 9;
export const HEIGHTS_WALL_FLOATS = 6;
const FLOAT_BYTES = 4;
const CELL_SLOT_BYTES = 2;
const CELL_NAME_MAX_BYTES = 64;
const CELL_NAMES_MAX = 0xffff;
export const HEIGHTS_MAX_TRIANGLES = 100_000;
export const HEIGHTS_MAX_WALLS = 100_000;
/** the largest size of any number: keeps a difference of two heights finite in float32 */
export const HEIGHTS_MAX_ABS = 1e9;

/** the largest heights file that names no cells: the header and the most triangles and walls */
export const HEIGHTS_MAX_BYTES =
    HEIGHTS_HEADER_BYTES +
    (HEIGHTS_MAX_TRIANGLES * HEIGHTS_TRIANGLE_FLOATS + HEIGHTS_MAX_WALLS * HEIGHTS_WALL_FLOATS) *
        FLOAT_BYTES;

/** the largest heights file of any version: version 2's header, its slots and the most names */
export const HEIGHTS_CELLS_MAX_BYTES =
    HEIGHTS_MAX_BYTES -
    HEIGHTS_HEADER_BYTES +
    HEIGHTS_CELLS_HEADER_BYTES +
    (HEIGHTS_MAX_TRIANGLES + HEIGHTS_MAX_WALLS) * CELL_SLOT_BYTES +
    CELL_NAMES_MAX * (CELL_NAME_MAX_BYTES + 1);

/** The file a drawing's heights are written to, beside its SVG. */
export const heightsFile = (id: string): string => `maps/${id}.heights.bin`;

const textOf = (data: Uint8Array, from: number, size: number): string =>
    Array.from(data.subarray(from, from + size), b => String.fromCharCode(b)).join('');

/** Why a version 2 file's cell block (the slots, then the names) isn't one, or null. */
function cellsProblem(
    data: Uint8Array,
    view: DataView,
    o: { from: number; slots: number; names: number },
): string | null {
    let at = o.from + o.slots * CELL_SLOT_BYTES;
    if (at > data.length) return `length doesn't match its ${o.names} cell names`;
    for (let n = 0; n < o.names; n++) {
        const size = data[at] ?? 0;
        at += 1;
        if (size < 1 || size > CELL_NAME_MAX_BYTES || at + size > data.length)
            return `name ${n} isn't 1 to ${CELL_NAME_MAX_BYTES} bytes inside the file`;
        const name = textOf(data, at, size);
        if (!CELL_ID_PATTERN.test(name)) return `name ${n} (${name}) isn't a cell id`;
        at += size;
    }
    if (at !== data.length) return `length doesn't match its ${o.names} cell names`;
    for (let i = 0; i < o.slots; i++) {
        if (view.getUint16(o.from + i * CELL_SLOT_BYTES, true) > o.names)
            return `slot ${i} names a cell past the ${o.names} names`;
    }
    return null;
}

/** Why a file's floats aren't all finite and within the limit, or null. */
function numbersProblem(
    view: DataView,
    o: { headerBytes: number; floats: number; wallsAt: number },
): string | null {
    for (let i = 0; i < o.floats; i++) {
        const n = view.getFloat32(o.headerBytes + i * FLOAT_BYTES, true);
        if (Math.abs(n) <= HEIGHTS_MAX_ABS) continue;
        const where =
            i < o.wallsAt
                ? `triangle ${Math.floor(i / HEIGHTS_TRIANGLE_FLOATS)}`
                : `wall ${Math.floor((i - o.wallsAt) / HEIGHTS_WALL_FLOATS)}`;
        return `${where} has a number that isn't finite or is over ${HEIGHTS_MAX_ABS}`;
    }
    const walls = (o.floats - o.wallsAt) / HEIGHTS_WALL_FLOATS;
    for (let w = 0; w < walls; w++) {
        const at = o.headerBytes + (o.wallsAt + w * HEIGHTS_WALL_FLOATS) * FLOAT_BYTES;
        if (view.getFloat32(at + 16, true) > view.getFloat32(at + 20, true))
            return `wall ${w}: bottom is above its top`;
    }
    return null;
}

/** Why bytes aren't a heights file, or null. Reads nothing past what the exact length allows. */
export function heightsProblem(data: Uint8Array): string | null {
    if (data.length < HEIGHTS_HEADER_BYTES) return 'shorter than a heights header';
    /* by loop, not a spread: plugin code runs it in the sandbox, which bounds spread calls */
    if (textOf(data, 0, 4) !== HEIGHTS_MAGIC) return 'not heights data';
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const version = view.getUint32(4, true);
    if (version !== HEIGHTS_VERSION && version !== HEIGHTS_CELLS_VERSION)
        return 'not heights version 1 or 2';
    const withCells = version === HEIGHTS_CELLS_VERSION;
    const headerBytes = withCells ? HEIGHTS_CELLS_HEADER_BYTES : HEIGHTS_HEADER_BYTES;
    if (data.length < headerBytes) return 'shorter than a heights header';
    const triangles = view.getUint32(8, true);
    const walls = view.getUint32(12, true);
    if (triangles > HEIGHTS_MAX_TRIANGLES) return `more than ${HEIGHTS_MAX_TRIANGLES} triangles`;
    if (walls > HEIGHTS_MAX_WALLS) return `more than ${HEIGHTS_MAX_WALLS} walls`;
    const floats = triangles * HEIGHTS_TRIANGLE_FLOATS + walls * HEIGHTS_WALL_FLOATS;
    const floatsEnd = headerBytes + floats * FLOAT_BYTES;
    if (withCells) {
        const names = view.getUint32(16, true);
        if (names > CELL_NAMES_MAX) return `more than ${CELL_NAMES_MAX} cell names`;
        if (data.length < floatsEnd) return `length doesn't match its ${triangles} triangles`;
        const problem = cellsProblem(data, view, {
            from: floatsEnd,
            slots: triangles + walls,
            names,
        });
        if (problem !== null) return problem;
    } else if (data.length !== floatsEnd) {
        return `length doesn't match its ${triangles} triangles and ${walls} walls`;
    }
    const wallsAt = triangles * HEIGHTS_TRIANGLE_FLOATS;
    return numbersProblem(view, { headerBytes, floats, wallsAt });
}

/** The cell of each triangle and wall of a version 2 file (MAP-109). */
export interface HeightsCells {
    /** the cell ids; a slot k names `names[k - 1]`, 0 is no cell */
    names: string[];
    /** a slot a triangle */
    triangles: Uint16Array;
    /** a slot a wall */
    walls: Uint16Array;
}

export interface HeightsData {
    /** 9 numbers a triangle: x, y, height of each corner */
    triangles: Float32Array;
    /** 6 numbers a wall: x1, y1, x2, y2, bottom, top */
    walls: Float32Array;
    /** absent for a file that names no cells (version 1) */
    cells?: HeightsCells;
}

function floatsOf(view: DataView, from: number, count: number): Float32Array {
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = view.getFloat32(from + i * FLOAT_BYTES, true);
    return out;
}

function slotsOf(view: DataView, from: number, count: number): Uint16Array {
    const out = new Uint16Array(count);
    for (let i = 0; i < count; i++) out[i] = view.getUint16(from + i * CELL_SLOT_BYTES, true);
    return out;
}

/** The cell block of a checked version 2 file, from where the slots start. */
function cellsOf(
    data: Uint8Array,
    view: DataView,
    o: { from: number; triangles: number; walls: number; names: number },
): HeightsCells {
    let at = o.from + (o.triangles + o.walls) * CELL_SLOT_BYTES;
    const names: string[] = [];
    for (let n = 0; n < o.names; n++) {
        const size = data[at] ?? 0;
        names.push(textOf(data, at + 1, size));
        at += 1 + size;
    }
    return {
        names,
        triangles: slotsOf(view, o.from, o.triangles),
        walls: slotsOf(view, o.from + o.triangles * CELL_SLOT_BYTES, o.walls),
    };
}

/** The triangles and walls of a heights file; throws the problem when it isn't one. */
export function decodeHeights(data: Uint8Array): HeightsData {
    const problem = heightsProblem(data);
    guard(problem === null, () => `heights: ${problem}`);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const withCells = view.getUint32(4, true) === HEIGHTS_CELLS_VERSION;
    const headerBytes = withCells ? HEIGHTS_CELLS_HEADER_BYTES : HEIGHTS_HEADER_BYTES;
    const triangleCount = view.getUint32(8, true);
    const wallCount = view.getUint32(12, true);
    const triangles = triangleCount * HEIGHTS_TRIANGLE_FLOATS;
    const walls = wallCount * HEIGHTS_WALL_FLOATS;
    const wallsFrom = headerBytes + triangles * FLOAT_BYTES;
    const slotsFrom = wallsFrom + walls * FLOAT_BYTES;
    return {
        triangles: floatsOf(view, headerBytes, triangles),
        walls: floatsOf(view, wallsFrom, walls),
        ...(withCells
            ? {
                  cells: cellsOf(data, view, {
                      from: slotsFrom,
                      triangles: triangleCount,
                      walls: wallCount,
                      names: view.getUint32(16, true),
                  }),
              }
            : {}),
    };
}

/**
 * A heights file from triangles (9 numbers each) and walls (6 each), for plugins and tests. Given
 * `triangleCells` or `wallCells` (one entry each, a cell id or undefined for none) it is version
 * 2, which a core that predates MAP-109 draws as the SVG; without them, version 1. Throws when a
 * list isn't one a triangle or wall, or a name is no cell id.
 */
export function encodeHeights(o: {
    triangles: readonly (readonly number[])[];
    walls: readonly (readonly number[])[];
    triangleCells?: ReadonlyArray<string | undefined>;
    wallCells?: ReadonlyArray<string | undefined>;
}): Uint8Array {
    o.triangles.forEach((t, i) =>
        guard(t.length === HEIGHTS_TRIANGLE_FLOATS, `triangle ${i} needs 9 numbers`),
    );
    o.walls.forEach((w, i) => guard(w.length === HEIGHTS_WALL_FLOATS, `wall ${i} needs 6 numbers`));
    const withCells = o.triangleCells !== undefined || o.wallCells !== undefined;
    const triangleCells = o.triangleCells ?? o.triangles.map(() => undefined);
    const wallCells = o.wallCells ?? o.walls.map(() => undefined);
    guard(triangleCells.length === o.triangles.length, 'one cell (or none) a triangle');
    guard(wallCells.length === o.walls.length, 'one cell (or none) a wall');
    const names: string[] = [];
    const slotOf = new Map<string, number>();
    const slots = [...triangleCells, ...wallCells].map(cell => {
        if (cell === undefined) return 0;
        guard(CELL_ID_PATTERN.test(cell), () => `"${cell}" is not a cell id`);
        let slot = slotOf.get(cell);
        if (slot === undefined) {
            names.push(cell);
            slot = names.length;
            slotOf.set(cell, slot);
        }
        return slot;
    });
    guard(names.length <= CELL_NAMES_MAX, 'more than 65,535 cells');
    const headerBytes = withCells ? HEIGHTS_CELLS_HEADER_BYTES : HEIGHTS_HEADER_BYTES;
    const floats =
        o.triangles.length * HEIGHTS_TRIANGLE_FLOATS + o.walls.length * HEIGHTS_WALL_FLOATS;
    const nameBytes = names.reduce((n, name) => n + 1 + name.length, 0);
    const cellBytes = withCells ? slots.length * CELL_SLOT_BYTES + nameBytes : 0;
    const out = new Uint8Array(headerBytes + floats * FLOAT_BYTES + cellBytes);
    out.set(Array.from(HEIGHTS_MAGIC, c => c.charCodeAt(0)));
    const view = new DataView(out.buffer);
    view.setUint32(4, withCells ? HEIGHTS_CELLS_VERSION : HEIGHTS_VERSION, true);
    view.setUint32(8, o.triangles.length, true);
    view.setUint32(12, o.walls.length, true);
    if (withCells) view.setUint32(16, names.length, true);
    let at = headerBytes;
    for (const n of [...o.triangles, ...o.walls].flat()) {
        view.setFloat32(at, n, true);
        at += FLOAT_BYTES;
    }
    if (!withCells) return out;
    for (const slot of slots) {
        view.setUint16(at, slot, true);
        at += CELL_SLOT_BYTES;
    }
    for (const name of names) {
        out[at] = name.length;
        out.set(
            Array.from(name, c => c.charCodeAt(0)),
            at + 1,
        );
        at += 1 + name.length;
    }
    return out;
}
