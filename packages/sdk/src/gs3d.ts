import { guard } from './guard.js';
import { CELL_ID_PATTERN } from './cell-id.js';

/*
 * GS3D, the layout of a 3D floor mesh (a mesh output's `data`), read by the core's writer
 * (`meshProblem`) and by the web app's 3D map (packages/web/src/map/mesh-gl.ts).
 *
 * Both versions start with a 32-byte header (little-endian): "GS3D", the version (u32 at 4),
 * the opaque count (8), the translucent count (12), and the mesh's centre height (f32 at 20).
 * A vertex is 36 bytes (pos f32×3, uv f32×2, tile u16×4, colour u8×4, wrap u8×2, 2 bytes of padding).
 *
 * Version 1: the counts are vertices; every triangle's three vertices are stored whole, the opaque
 * ones first, then the translucent ones.
 *
 * Version 2 (#273): the counts are indices, three to a triangle, the opaque triangles first.
 * u32 at 16 is the number of distinct vertices, u32 at 24 the bytes an index takes (2, or 4 once
 * the mesh has 65,536 vertices or more), u32 at 28 is 0 (reserved). The body is the vertices,
 * then the indices (opaque, then translucent), each an unsigned integer into the vertices.
 *
 * Version 3 (#329, MAP-93): version 2 with the cell of each triangle after the indices. u32 at 28
 * is the number of cell names N (0 only when every slot is 0, a mesh that names no cell). The body is the vertices, the indices, then a u16 a
 * triangle (opaque first, then translucent: 0 for no cell, k for the kth name), then the N names,
 * each a byte count (1 to 64) and that many bytes, a cell id as MAP-19's drawings tag shapes with.
 * A reader of versions 1 and 2 refuses it, so it never draws a hidden room (MAP-95).
 */

export const GS3D_VERTEX_BYTES = 36;
const GS3D_MAGIC = 'GS3D';
const GS3D_HEADER_BYTES = 32;
/** The most vertices a 16-bit mesh holds: indices 0 to 65534, because 65535 is WebGL 2's primitive
 * restart index, which ends a triangle early and draws nothing for it. */
export const GS3D_MAX_VERTICES_16_BIT = 65_535;

export interface Gs3dMesh {
    version: 1 | 2 | 3;
    /** vertices (version 1) or indices (version 2) of the opaque triangles, drawn first */
    opaqueCount: number;
    /** the same, of the translucent triangles, drawn after them */
    xluCount: number;
    centerY: number;
    /** the vertex block (a view into the bytes it was read from): 36 bytes each */
    vertices: Uint8Array;
    /** version 2's indices, opaque then translucent; null in version 1 */
    indices: Uint16Array | Uint32Array | null;
    /** version 3's cell of each triangle (opaque first), undefined for none; null in versions 1 and 2 */
    triangleCells: (string | undefined)[] | null;
}

type Read = { mesh: Gs3dMesh } | { problem: string };

function readIndices(data: Uint8Array, start: number, count: number, width: 2 | 4) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const out = width === 2 ? new Uint16Array(count) : new Uint32Array(count);
    for (let i = 0; i < count; i++) {
        out[i] =
            width === 2 ? view.getUint16(start + i * 2, true) : view.getUint32(start + i * 4, true);
    }
    return out;
}

/** What is wrong with an indexed mesh's header counts, or null. */
function headerProblem(h: {
    version: 2 | 3;
    width: number;
    nameCount: number;
    opaqueCount: number;
    xluCount: number;
    vertexCount: number;
}): string | null {
    if (h.version === 2 && h.nameCount !== 0) return 'reserved header bytes are not 0';
    if (h.opaqueCount % 3 !== 0 || h.xluCount % 3 !== 0) {
        return `${h.opaqueCount} + ${h.xluCount} indices aren't whole triangles`;
    }
    if (h.width === 2 && h.vertexCount > GS3D_MAX_VERTICES_16_BIT) {
        return `${h.vertexCount} vertices need 32-bit indices`;
    }
    return null;
}

function readIndexed(data: Uint8Array, view: DataView, version: 2 | 3): Read {
    const opaqueCount = view.getUint32(8, true);
    const xluCount = view.getUint32(12, true);
    const vertexCount = view.getUint32(16, true);
    const width = view.getUint32(24, true);
    if (width !== 2 && width !== 4) return { problem: `index width ${width} isn't 2 or 4` };
    const nameCount = view.getUint32(28, true);
    const bad = headerProblem({ version, width, nameCount, opaqueCount, xluCount, vertexCount });
    if (bad) return { problem: bad };
    const indexCount = opaqueCount + xluCount;
    const vertexEnd = GS3D_HEADER_BYTES + vertexCount * GS3D_VERTEX_BYTES;
    const indexEnd = vertexEnd + indexCount * width;
    const triangles = indexCount / 3;
    const cellsEnd = indexEnd + (version === 3 ? triangles * 2 : 0);
    if (version === 2 ? data.length !== indexEnd : data.length < cellsEnd) {
        return {
            problem: `length doesn't match its ${vertexCount} vertices and ${indexCount} indices`,
        };
    }
    const indices = readIndices(data, vertexEnd, indexCount, width);
    for (let i = 0; i < indices.length; i++) {
        const at = indices[i] ?? 0;
        if (at >= vertexCount)
            return { problem: `index ${i} is ${at}, past ${vertexCount} vertices` };
    }
    const triangleCells =
        version === 3 ? readCells(data, view, { slotsEnd: cellsEnd, triangles, nameCount }) : null;
    if (triangleCells && 'problem' in triangleCells) return triangleCells;
    return {
        mesh: {
            version,
            opaqueCount,
            xluCount,
            centerY: view.getFloat32(20, true),
            vertices: data.subarray(GS3D_HEADER_BYTES, vertexEnd),
            indices,
            triangleCells: triangleCells ? triangleCells.cells : null,
        },
    };
}

/** Version 3's cell block: `triangles` u16 slots ending at `slotsEnd`, then `nameCount` names. */
function readCells(
    data: Uint8Array,
    view: DataView,
    { slotsEnd, triangles, nameCount }: { slotsEnd: number; triangles: number; nameCount: number },
): { cells: (string | undefined)[] } | { problem: string } {
    const names: string[] = [];
    let at = slotsEnd;
    for (let n = 0; n < nameCount; n++) {
        const length = data[at];
        if (length === undefined || length < 1 || at + 1 + length > data.length) {
            return { problem: `length doesn't match its ${nameCount} cell names` };
        }
        const name = Array.from(data.subarray(at + 1, at + 1 + length), b =>
            String.fromCharCode(b),
        ).join('');
        if (!CELL_ID_PATTERN.test(name)) {
            return { problem: `name ${n} (${name}) isn't a cell id` };
        }
        names.push(name);
        at += 1 + length;
    }
    if (at !== data.length) return { problem: `length doesn't match its ${nameCount} cell names` };
    const cells: (string | undefined)[] = [];
    for (let t = 0; t < triangles; t++) {
        const slot = view.getUint16(slotsEnd - (triangles - t) * 2, true);
        if (slot > nameCount) {
            return { problem: `triangle ${t} names cell ${slot}, past ${nameCount} names` };
        }
        cells.push(slot === 0 ? undefined : names[slot - 1]);
    }
    return { cells };
}

function readMesh(data: Uint8Array): Read {
    if (data.length < GS3D_HEADER_BYTES) return { problem: 'shorter than a GS3D header' };
    /* by loop, not a spread: plugin code runs it in the sandbox, which bounds spread calls */
    const magic = Array.from(data.subarray(0, 4), b => String.fromCharCode(b)).join('');
    if (magic !== GS3D_MAGIC) return { problem: 'not GS3D' };
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const version = view.getUint32(4, true);
    if (version === 2 || version === 3) return readIndexed(data, view, version);
    if (version !== 1) return { problem: 'not GS3D version 1, 2 or 3' };
    /* opaque vertices, then translucent ones */
    const opaqueCount = view.getUint32(8, true);
    const xluCount = view.getUint32(12, true);
    const vertices = opaqueCount + xluCount;
    if (data.length !== GS3D_HEADER_BYTES + vertices * GS3D_VERTEX_BYTES) {
        return { problem: `length doesn't match its ${vertices} vertices` };
    }
    return {
        mesh: {
            version: 1,
            opaqueCount,
            xluCount,
            centerY: view.getFloat32(20, true),
            vertices: data.subarray(GS3D_HEADER_BYTES),
            indices: null,
            triangleCells: null,
        },
    };
}

/** Why bytes aren't a GS3D mesh (version 1, 2 or 3: magic, counts, length, every index inside the
 * vertices), or null. */
export function meshProblem(data: Uint8Array): string | null {
    const read = readMesh(data);
    return 'problem' in read ? read.problem : null;
}

/** A GS3D mesh, version 1, 2 or 3, checked; throws why it isn't one (`meshProblem`). */
export function parseMesh(data: Uint8Array): Gs3dMesh {
    const read = readMesh(data);
    guard(!('problem' in read), () => `mesh is ${'problem' in read ? read.problem : ''}`);
    return read.mesh;
}

function writeHeader(version: 1 | 2 | 3, head: number[], centerY: number): Uint8Array {
    const out = new Uint8Array(GS3D_HEADER_BYTES);
    const view = new DataView(out.buffer);
    out.set([...GS3D_MAGIC].map(c => c.charCodeAt(0)));
    view.setUint32(4, version, true);
    head.forEach((value, i) => view.setUint32(8 + i * 4, value, true));
    view.setFloat32(20, centerY, true);
    return out;
}

/** The bytes of a vertex as a map key: its nine words. */
function vertexKey(vertices: Uint8Array, at: number): string {
    const view = new DataView(vertices.buffer, vertices.byteOffset + at, GS3D_VERTEX_BYTES);
    const words: number[] = [];
    for (let w = 0; w < GS3D_VERTEX_BYTES; w += 4) words.push(view.getUint32(w, true));
    return words.join(',');
}

/** A version 1 mesh's distinct vertices (byte offsets of the first of each) and each vertex's slot. */
function indexVertices(mesh: Gs3dMesh) {
    const total = mesh.opaqueCount + mesh.xluCount;
    const slots = new Map<string, number>();
    const firstAt: number[] = [];
    const indices = new Uint32Array(total);
    for (let i = 0; i < total; i++) {
        const key = vertexKey(mesh.vertices, i * GS3D_VERTEX_BYTES);
        let slot = slots.get(key);
        if (slot === undefined) {
            slot = firstAt.length;
            slots.set(key, slot);
            firstAt.push(i * GS3D_VERTEX_BYTES);
        }
        indices[i] = slot;
    }
    return { firstAt, indices, width: firstAt.length > GS3D_MAX_VERTICES_16_BIT ? 4 : 2 } as const;
}

/** The bytes of an indexed mesh (version 2, or 3 given its cell block) from a version 1 mesh. */
function writeIndexed(
    mesh: Gs3dMesh,
    indexed: ReturnType<typeof indexVertices>,
    { version, cellBlock, nameCount }: { version: 2 | 3; cellBlock: Uint8Array; nameCount: number },
): Uint8Array {
    const { firstAt, indices, width } = indexed;
    const total = indices.length;
    const vertexBytes = firstAt.length * GS3D_VERTEX_BYTES;
    const out = new Uint8Array(GS3D_HEADER_BYTES + vertexBytes + total * width + cellBlock.length);
    out.set(
        writeHeader(
            version,
            [mesh.opaqueCount, mesh.xluCount, firstAt.length, 0, width, nameCount],
            mesh.centerY,
        ),
    );
    /* writeHeader put centerY at 20; the words above fill 8 to 31, the last (28) the name count */
    firstAt.forEach((from, n) => {
        out.set(
            mesh.vertices.subarray(from, from + GS3D_VERTEX_BYTES),
            GS3D_HEADER_BYTES + n * GS3D_VERTEX_BYTES,
        );
    });
    const view = new DataView(out.buffer);
    const base = GS3D_HEADER_BYTES + vertexBytes;
    for (let i = 0; i < total; i++) {
        const at = indices[i] ?? 0;
        if (width === 2) view.setUint16(base + i * 2, at, true);
        else view.setUint32(base + i * 4, at, true);
    }
    out.set(cellBlock, base + total * width);
    return out;
}

/**
 * A version 1 mesh as version 2: each distinct vertex (byte for byte) stored once, the triangles as
 * indices (16-bit, 32-bit from 65,536 vertices). A plugin adopts it by returning
 * `indexMesh(vertexList)` for its mesh's `data`. Where version 2 would not be smaller (few vertices
 * are shared), `v1` comes back as it is: a bigger file gains nothing, and a core or page from before
 * version 2 still reads it. Throws if `v1` isn't a version 1 mesh, or its lists aren't whole
 * triangles (the core refuses a version 2 mesh whose are not).
 */
export function indexMesh(v1: Uint8Array): Uint8Array {
    const mesh = parseMesh(v1);
    guard(mesh.version === 1, 'indexMesh takes a version 1 mesh');
    guard(
        mesh.opaqueCount % 3 === 0 && mesh.xluCount % 3 === 0,
        () => `${mesh.opaqueCount} + ${mesh.xluCount} vertices aren't whole triangles`,
    );
    const indexed = indexVertices(mesh);
    const total = indexed.indices.length;
    const size =
        GS3D_HEADER_BYTES + indexed.firstAt.length * GS3D_VERTEX_BYTES + total * indexed.width;
    if (size >= v1.length) return v1;
    return writeIndexed(mesh, indexed, { version: 2, cellBlock: new Uint8Array(0), nameCount: 0 });
}

/**
 * A mesh as version 3 (MAP-93): the same triangles, each with its cell, so a map that hides cells
 * (MAP-19) can draw the explored ones in 3D. `cells` is one entry a triangle, the opaque ones
 * first then the translucent ones, a cell id or undefined for a triangle in no cell. Takes version
 * 1 or 2; throws when `cells` is not one a triangle or a name is no cell id. **A plugin that uses
 * it sets `minSdk` to 0.31.0**: a core before it refuses version 3 (MAP-95).
 */
export function meshWithCells(
    mesh: Uint8Array,
    cells: ReadonlyArray<string | undefined>,
): Uint8Array {
    const list = parseMesh(meshVertexList(mesh));
    const triangles = (list.opaqueCount + list.xluCount) / 3;
    guard(
        Number.isInteger(triangles) && cells.length === triangles,
        () => `${cells.length} cells for ${triangles} triangles: one a triangle`,
    );
    const names: string[] = [];
    const slotOf = new Map<string, number>();
    const slots = new Uint8Array(triangles * 2);
    const slotView = new DataView(slots.buffer);
    cells.forEach((cell, t) => {
        if (cell === undefined) return;
        guard(CELL_ID_PATTERN.test(cell), () => `"${cell}" is not a cell id`);
        let slot = slotOf.get(cell);
        if (slot === undefined) {
            names.push(cell);
            slot = names.length;
            slotOf.set(cell, slot);
        }
        slotView.setUint16(t * 2, slot, true);
    });
    guard(names.length <= 0xffff, 'more than 65,535 cells');
    const nameBytes = names.flatMap(name => [
        name.length,
        ...Array.from(name, c => c.charCodeAt(0)),
    ]);
    const block = new Uint8Array(slots.length + nameBytes.length);
    block.set(slots);
    block.set(nameBytes, slots.length);
    return writeIndexed(list, indexVertices(list), {
        version: 3,
        cellBlock: block,
        nameCount: names.length,
    });
}

/** Any GS3D mesh as a version 1 vertex list: version 2's indices written out as whole vertices. */
export function meshVertexList(data: Uint8Array): Uint8Array {
    const mesh = parseMesh(data);
    const count = mesh.indices ? mesh.indices.length : mesh.opaqueCount + mesh.xluCount;
    const out = new Uint8Array(GS3D_HEADER_BYTES + count * GS3D_VERTEX_BYTES);
    out.set(writeHeader(1, [mesh.opaqueCount, mesh.xluCount], mesh.centerY));
    for (let i = 0; i < count; i++) {
        const from = (mesh.indices ? (mesh.indices[i] ?? 0) : i) * GS3D_VERTEX_BYTES;
        out.set(
            mesh.vertices.subarray(from, from + GS3D_VERTEX_BYTES),
            GS3D_HEADER_BYTES + i * GS3D_VERTEX_BYTES,
        );
    }
    return out;
}
