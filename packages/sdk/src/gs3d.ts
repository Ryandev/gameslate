import { guard } from './guard.js';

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
 */

export const GS3D_VERTEX_BYTES = 36;
const GS3D_MAGIC = 'GS3D';
const GS3D_HEADER_BYTES = 32;
/** The most vertices a 16-bit mesh holds: indices 0 to 65534, because 65535 is WebGL 2's primitive
 * restart index, which ends a triangle early and draws nothing for it. */
export const GS3D_MAX_VERTICES_16_BIT = 65_535;

export interface Gs3dMesh {
    version: 1 | 2;
    /** vertices (version 1) or indices (version 2) of the opaque triangles, drawn first */
    opaqueCount: number;
    /** the same, of the translucent triangles, drawn after them */
    xluCount: number;
    centerY: number;
    /** the vertex block (a view into the bytes it was read from): 36 bytes each */
    vertices: Uint8Array;
    /** version 2's indices, opaque then translucent; null in version 1 */
    indices: Uint16Array | Uint32Array | null;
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

function readV2(data: Uint8Array, view: DataView): Read {
    const opaqueCount = view.getUint32(8, true);
    const xluCount = view.getUint32(12, true);
    const vertexCount = view.getUint32(16, true);
    const width = view.getUint32(24, true);
    if (width !== 2 && width !== 4) return { problem: `index width ${width} isn't 2 or 4` };
    if (view.getUint32(28, true) !== 0) return { problem: 'reserved header bytes are not 0' };
    if (opaqueCount % 3 !== 0 || xluCount % 3 !== 0) {
        return { problem: `${opaqueCount} + ${xluCount} indices aren't whole triangles` };
    }
    if (width === 2 && vertexCount > GS3D_MAX_VERTICES_16_BIT) {
        return { problem: `${vertexCount} vertices need 32-bit indices` };
    }
    const indexCount = opaqueCount + xluCount;
    const vertexEnd = GS3D_HEADER_BYTES + vertexCount * GS3D_VERTEX_BYTES;
    if (data.length !== vertexEnd + indexCount * width) {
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
    return {
        mesh: {
            version: 2,
            opaqueCount,
            xluCount,
            centerY: view.getFloat32(20, true),
            vertices: data.subarray(GS3D_HEADER_BYTES, vertexEnd),
            indices,
        },
    };
}

function readMesh(data: Uint8Array): Read {
    if (data.length < GS3D_HEADER_BYTES) return { problem: 'shorter than a GS3D header' };
    /* by loop, not a spread: plugin code runs it in the sandbox, which bounds spread calls */
    const magic = Array.from(data.subarray(0, 4), b => String.fromCharCode(b)).join('');
    if (magic !== GS3D_MAGIC) return { problem: 'not GS3D' };
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const version = view.getUint32(4, true);
    if (version === 2) return readV2(data, view);
    if (version !== 1) return { problem: 'not GS3D version 1 or 2' };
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
        },
    };
}

/** Why bytes aren't a GS3D mesh (version 1 or 2: magic, counts, length, every index inside the
 * vertices), or null. */
export function meshProblem(data: Uint8Array): string | null {
    const read = readMesh(data);
    return 'problem' in read ? read.problem : null;
}

/** A GS3D mesh, version 1 or 2, checked; throws why it isn't one (`meshProblem`). */
export function parseMesh(data: Uint8Array): Gs3dMesh {
    const read = readMesh(data);
    guard(!('problem' in read), () => `mesh is ${'problem' in read ? read.problem : ''}`);
    return read.mesh;
}

function writeHeader(version: 1 | 2, head: number[], centerY: number): Uint8Array {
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
    const width = firstAt.length > GS3D_MAX_VERTICES_16_BIT ? 4 : 2;
    const vertexBytes = firstAt.length * GS3D_VERTEX_BYTES;
    if (GS3D_HEADER_BYTES + vertexBytes + total * width >= v1.length) return v1;
    const out = new Uint8Array(GS3D_HEADER_BYTES + vertexBytes + total * width);
    out.set(
        writeHeader(2, [mesh.opaqueCount, mesh.xluCount, firstAt.length, 0, width], mesh.centerY),
    );
    /* writeHeader put centerY at 20; the words above fill 8 to 27 */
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
    return out;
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
