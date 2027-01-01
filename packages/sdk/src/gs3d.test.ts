import { describe, expect, it } from 'vitest';
import { isValidAssetOutput } from './assets-schema.js';
import {
    GS3D_VERTEX_BYTES,
    indexMesh,
    meshProblem,
    meshVertexList,
    meshWithCells,
    parseMesh,
} from './gs3d.js';

/* Hand-made meshes: no game data. */

/** A vertex whose 36 bytes all come from `seed`, so two seeds are two different vertices. */
function vertex(seed: number): Uint8Array {
    const bytes = new Uint8Array(GS3D_VERTEX_BYTES);
    const view = new DataView(bytes.buffer);
    for (let w = 0; w < GS3D_VERTEX_BYTES; w += 4) view.setUint32(w, seed * 9 + w + 1, true);
    return bytes;
}

/** A version 1 mesh: the opaque triangles' vertex seeds, then the translucent ones'. */
function v1Mesh(opaque: number[], xlu: number[], centerY = 12.5): Uint8Array {
    const out = new Uint8Array(32 + (opaque.length + xlu.length) * GS3D_VERTEX_BYTES);
    out.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(out.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, opaque.length, true);
    view.setUint32(12, xlu.length, true);
    view.setFloat32(20, centerY, true);
    [...opaque, ...xlu].forEach((seed, i) => out.set(vertex(seed), 32 + i * GS3D_VERTEX_BYTES));
    return out;
}

/* a quad (two triangles sharing an edge) and one translucent triangle sharing a corner with it */
const QUAD = [0, 1, 2, 2, 1, 3];
const WATER = [3, 4, 5];

/** The triangles a mesh draws, each as the bytes of its three vertices, in a pass's order. */
function triangles(data: Uint8Array): string[][] {
    const list = meshVertexList(data);
    const mesh = parseMesh(list);
    const verts = Array.from({ length: mesh.opaqueCount + mesh.xluCount }, (_, i) =>
        Array.from(mesh.vertices.subarray(i * 36, i * 36 + 36)).join('.'),
    );
    const out: string[][] = [];
    for (let i = 0; i < verts.length; i += 3) out.push(verts.slice(i, i + 3));
    return out;
}

/** A version 2 mesh written by hand: vertex seeds, then the indices of each pass. */
function v2Mesh(seeds: number[], opaque: number[], xlu: number[], width: 2 | 4 = 2): Uint8Array {
    const out = new Uint8Array(32 + seeds.length * 36 + (opaque.length + xlu.length) * width);
    out.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(out.buffer);
    view.setUint32(4, 2, true);
    view.setUint32(8, opaque.length, true);
    view.setUint32(12, xlu.length, true);
    view.setUint32(16, seeds.length, true);
    view.setFloat32(20, 12.5, true);
    view.setUint32(24, width, true);
    seeds.forEach((seed, i) => out.set(vertex(seed), 32 + i * 36));
    [...opaque, ...xlu].forEach((at, i) => {
        const pos = 32 + seeds.length * 36 + i * width;
        if (width === 2) view.setUint16(pos, at, true);
        else view.setUint32(pos, at, true);
    });
    return out;
}

describe('GS3D version 2', () => {
    it('MAP-56: indexing a version 1 mesh stores each distinct vertex once and draws the same triangles', () => {
        const v1 = v1Mesh(QUAD, WATER);
        const v2 = indexMesh(v1);
        const mesh = parseMesh(v2);
        expect(mesh.version).toBe(2);
        expect(meshProblem(v2)).toBeNull();
        /* 9 listed vertices, 6 distinct (seeds 0 to 5) */
        expect(mesh.vertices.length / 36).toBe(6);
        expect(mesh.opaqueCount).toBe(6);
        expect(mesh.xluCount).toBe(3);
        expect(mesh.centerY).toBe(12.5);
        expect(v2.length).toBe(32 + 6 * 36 + 9 * 2);
        expect(v2.length).toBeLessThan(v1.length);
        /* the same triangles, in the same order, byte for byte (the v1 form is what comes back) */
        expect(triangles(v2)).toEqual(triangles(v1));
        expect(meshVertexList(v2)).toEqual(v1);
        /* first seen, first stored: the quad's indices */
        expect(Array.from(mesh.indices ?? [])).toEqual([0, 1, 2, 2, 1, 3, 3, 4, 5]);
    });

    it('MAP-56: vertices that differ in one byte stay two vertices', () => {
        const v1 = v1Mesh([0, 1, 2, 0, 1, 2], []);
        /* the second copy of the first vertex differs in its last padding byte */
        v1[32 + 3 * 36 + 35] = 0x7f;
        const mesh = parseMesh(indexMesh(v1));
        expect(mesh.vertices.length / 36).toBe(4);
        expect(Array.from(mesh.indices ?? [])).toEqual([0, 1, 2, 3, 1, 2]);
    });

    it('MAP-57: a version 1 mesh is still a mesh, read as its vertex list', () => {
        const v1 = v1Mesh(QUAD, WATER);
        expect(meshProblem(v1)).toBeNull();
        expect(isValidAssetOutput({ kind: 'mesh', id: 'm', atlas: 'a', data: v1 })).toBe(true);
        const mesh = parseMesh(v1);
        expect([mesh.version, mesh.opaqueCount, mesh.xluCount, mesh.indices]).toEqual([
            1,
            6,
            3,
            null,
        ]);
        expect(mesh.vertices.length).toBe(9 * 36);
        expect(meshProblem(v1.subarray(0, v1.length - 1))).toMatch(/vertices/);
    });

    it('MAP-58: indices take 16 bits up to 65,535 vertices and 32 bits from 65,536', () => {
        /* 75,000 listed vertices (25,000 triangles); the boundary is how many are distinct.
         * Index 65,535 is WebGL 2's primitive restart, so a 16-bit mesh never holds it. */
        const list = (distinct: number) =>
            v1Mesh(
                Array.from({ length: 75_000 }, (_, i) => (i < distinct ? i : i - distinct)),
                [],
            );
        const small = parseMesh(indexMesh(list(65_535)));
        expect(small.indices).toBeInstanceOf(Uint16Array);
        expect(small.vertices.length / 36).toBe(65_535);
        expect(small.indices?.[65_534]).toBe(65_534);
        const big = indexMesh(list(65_536));
        const wide = parseMesh(big);
        expect(wide.indices).toBeInstanceOf(Uint32Array);
        expect(wide.vertices.length / 36).toBe(65_536);
        expect(wide.indices?.[65_535]).toBe(65_535);
        expect(big.length).toBe(32 + 65_536 * 36 + 75_000 * 4);
        /* both read back to the list they came from */
        expect(meshVertexList(big)).toEqual(list(65_536));
        expect(meshVertexList(indexMesh(list(65_535)))).toEqual(list(65_535));
    });

    it('MAP-58: a hand-made 32-bit mesh reads', () => {
        const mesh = parseMesh(v2Mesh([0, 1, 2], [0, 1, 2], [], 4));
        expect(mesh.indices).toBeInstanceOf(Uint32Array);
        expect(Array.from(mesh.indices ?? [])).toEqual([0, 1, 2]);
    });

    it('MAP-56: with too few shared vertices the version 1 bytes come back, as they are smaller', () => {
        /* 3,000 listed, 2,900 distinct: version 2 would be 110,432 bytes against 108,032 */
        const list = (distinct: number) =>
            v1Mesh(
                Array.from({ length: 3_000 }, (_, i) => (i < distinct ? i : i - distinct)),
                [],
            );
        expect(indexMesh(list(2_900))).toEqual(list(2_900));
        expect(parseMesh(indexMesh(list(2_900))).version).toBe(1);
        /* and where version 2 is smaller, it is version 2 */
        expect(parseMesh(indexMesh(list(1_000))).version).toBe(2);
    });

    it('MAP-60: indexMesh refuses lists that are not whole triangles, which the core would refuse', () => {
        expect(() => indexMesh(v1Mesh([0, 1, 2, 3], []))).toThrow(/whole triangles/);
        expect(() => indexMesh(v1Mesh([0, 1, 2], [0, 1]))).toThrow(/whole triangles/);
        expect(() => indexMesh(v1Mesh([0, 1, 2, 3, 4, 5], [0, 1, 2]))).not.toThrow();
    });

    it('MAP-60: indexMesh takes version 1 only and throws on bytes that are no mesh', () => {
        expect(() => indexMesh(v2Mesh([0, 1, 2], [0, 1, 2], []))).toThrow(/version 1/);
        expect(() => indexMesh(new Uint8Array(8))).toThrow(/GS3D header/);
        expect(() => indexMesh(v1Mesh(QUAD, WATER).subarray(0, 60))).toThrow(/vertices/);
        /* the helper's output is what the core's writer checks */
        expect(
            isValidAssetOutput({
                kind: 'mesh',
                id: 'm',
                atlas: 'a',
                data: indexMesh(v1Mesh(QUAD, WATER)),
            }),
        ).toBe(true);
    });
});

describe('a malformed GS3D version 2 is refused', () => {
    const good = () => v2Mesh([0, 1, 2, 3], [0, 1, 2, 2, 1, 3], [3, 2, 1]);
    const patch = (offset: number, value: number) => {
        const data = good();
        new DataView(data.buffer).setUint32(offset, value, true);
        return data;
    };

    it('MAP-59: the good one reads', () => {
        expect(meshProblem(good())).toBeNull();
    });

    /* fuzz-style: every cut of the file, and a byte too many */
    it('MAP-59: every truncation is refused, and so is a trailing byte', () => {
        const data = good();
        for (let cut = 0; cut < data.length; cut++) {
            expect(meshProblem(data.subarray(0, cut)), `cut at ${cut}`).not.toBeNull();
        }
        const longer = new Uint8Array(data.length + 1);
        longer.set(data);
        expect(meshProblem(longer)).toMatch(/length/);
    });

    it.each([
        ['bad magic', () => Object.assign(good(), { 0: 0x58 }), /not GS3D/],
        ['version 4', () => patch(4, 4), /version 1, 2 or 3/],
        ['index width 3', () => patch(24, 3), /width 3/],
        ['index width 0', () => patch(24, 0), /width 0/],
        ['reserved bytes set', () => patch(28, 1), /reserved/],
        ['opaque count not whole triangles', () => patch(8, 5), /whole triangles/],
        ['translucent count not whole triangles', () => patch(12, 4), /whole triangles/],
        ['vertex count too big for the length', () => patch(16, 5), /length/],
        ['vertex count huge', () => patch(16, 0xffff_ffff), /length|32-bit/],
        ['an index count huge', () => patch(8, 0xffff_fffc), /length/],
        ['16-bit index with more vertices than it reaches', () => patch(16, 65_536), /32-bit/],
    ])('MAP-59: %s', (_name, make, why) => {
        expect(meshProblem(make())).toMatch(why);
    });

    it('MAP-59: an index past the vertices is refused, 16-bit and 32-bit', () => {
        expect(meshProblem(v2Mesh([0, 1, 2], [0, 1, 3], []))).toMatch(/index 2 is 3, past 3/);
        expect(meshProblem(v2Mesh([0, 1, 2], [0, 1, 2], [2, 2, 70_000], 4))).toMatch(
            /index 5 is 70000/,
        );
        expect(() => parseMesh(v2Mesh([0, 1, 2], [0, 1, 3], []))).toThrow(/past 3 vertices/);
    });
});

describe('GS3D version 3: the cell of each triangle', () => {
    /* three triangles: two opaque (a quad), one translucent; ids a plugin chose, no game's */
    const base = () => indexMesh(v1Mesh(QUAD, WATER));
    const cells = ['room-a', undefined, 'room:b'];
    const made = () => meshWithCells(base(), cells);

    it('MAP-93: gives the same triangles as the mesh it was made from, each with its cell', () => {
        const mesh = parseMesh(made());
        expect(mesh.version).toBe(3);
        expect(mesh.triangleCells).toEqual(cells);
        expect(triangles(made())).toEqual(triangles(base()));
    });

    it('MAP-93: a version 1 mesh takes cells too, and a version 1 or 2 mesh names none', () => {
        const v1 = v1Mesh(QUAD, WATER);
        expect(triangles(meshWithCells(v1, cells))).toEqual(triangles(v1));
        expect(parseMesh(v1).triangleCells).toBeNull();
        expect(parseMesh(base()).triangleCells).toBeNull();
    });

    it('MAP-93: one cell per triangle, or it throws', () => {
        expect(() => meshWithCells(base(), ['a', 'b'])).toThrow(/3 triangles/);
        expect(() => meshWithCells(base(), ['a', 'b', 'c', 'd'])).toThrow(/3 triangles/);
    });

    it('MAP-94: a name that is no cell id is refused when it is written', () => {
        expect(() => meshWithCells(base(), ['has space', undefined, 'ok'])).toThrow(/cell id/);
        expect(() => meshWithCells(base(), ['', undefined, 'ok'])).toThrow(/cell id/);
    });

    it('MAP-94: every truncation is refused, and so is a trailing byte', () => {
        const data = made();
        expect(meshProblem(data)).toBeNull();
        for (let cut = 0; cut < data.length; cut++) {
            expect(meshProblem(data.subarray(0, cut)), `cut at ${cut}`).not.toBeNull();
        }
        const longer = new Uint8Array(data.length + 1);
        longer.set(data);
        expect(meshProblem(longer)).toMatch(/length/);
    });

    it('MAP-94: a triangle whose cell is past the names is refused', () => {
        const data = made();
        const view = new DataView(data.buffer);
        const slots = 32 + parseMesh(data).vertices.length + 9 * 2;
        view.setUint16(slots, 9, true);
        expect(meshProblem(data)).toMatch(/cell 9/);
    });

    it('MAP-94: a name that is no cell id is refused when it is read', () => {
        const data = made();
        const at = data.length - 'room:b'.length;
        data[at] = 0x20;
        expect(meshProblem(data)).toMatch(/cell id/);
    });

    it('MAP-95: a reader that knows versions 1 and 2 only gets no cells and no mesh', () => {
        const data = made();
        /* what such a reader sees of it: the version it knows how to read */
        new DataView(data.buffer).setUint32(4, 2, true);
        expect(meshProblem(data)).not.toBeNull();
        expect(meshProblem(v1Mesh(QUAD, WATER))).toBeNull();
        expect(meshProblem(base())).toBeNull();
    });

    /* Why: flipping the version word of a v3 mesh fails on length, not on version, so it never
     * ran an older reader (#356). This is a fixed v3 mesh against a copy of the reader as it was
     * before version 3 (versions 1 and 2 only, the version check as it then read) */
    it('MAP-95: a fixed version 3 mesh is refused by a reader of versions 1 and 2 only', () => {
        const hex = (...parts: string[]) =>
            Uint8Array.from(parts.join('').match(/../g) ?? [], b => parseInt(b, 16));
        const v3 = hex(
            '47533344', // GS3D
            '03000000', // version 3
            '03000000', // opaque indices
            '00000000', // translucent indices
            '03000000', // distinct vertices
            '00000000', // centre height
            '02000000', // index width
            '01000000', // one cell name
            '00'.repeat(3 * GS3D_VERTEX_BYTES), // three vertices
            '000001000200', // indices 0, 1, 2
            '0100', // the triangle's cell is the first name
            '0161', // the name "a"
        );
        /* the old reader: magic, then the versions it knows, and v2's exact length */
        const oldReader = (data: Uint8Array): string | null => {
            const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
            if (String.fromCharCode(...data.subarray(0, 4)) !== 'GS3D') return 'not GS3D';
            const version = view.getUint32(4, true);
            if (version === 2) {
                const need =
                    32 +
                    view.getUint32(16, true) * 36 +
                    (view.getUint32(8, true) + view.getUint32(12, true)) * view.getUint32(24, true);
                return data.length === need ? null : 'length';
            }
            if (version !== 1) return 'not GS3D version 1 or 2';
            return null;
        };
        expect(oldReader(v3)).toBe('not GS3D version 1 or 2');
        /* the same copy reads what it always did, so the refusal is the version's */
        expect(oldReader(v1Mesh(QUAD, WATER))).toBeNull();
        expect(oldReader(base())).toBeNull();
        /* and today's reader still takes the fixed bytes, so they are a real version 3 mesh */
        expect(meshProblem(v3)).toBeNull();
        expect(parseMesh(v3).version).toBe(3);
    });

    it('MAP-93: a mesh with cells is a valid asset output', () => {
        expect(isValidAssetOutput({ kind: 'mesh', id: 'm', data: made(), atlas: 'a' })).toBe(true);
    });
});
