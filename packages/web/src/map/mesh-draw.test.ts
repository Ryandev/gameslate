import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { indexMesh } from '@mabelguide/sdk';
import { clearMesh, drawMesh, uploadMesh, type MeshGl, type MeshView } from './mesh-draw.js';
import { meshBuffers } from './mesh-gl.js';

/* A WebGL context that records calls by name; GL constants read back as their own names. */
function recordingGl(calls: string[], has32BitIndices = false): WebGLRenderingContext {
    const gl: unknown = new Proxy(
        {},
        {
            get: (_t, key: string) =>
                /^[A-Z_0-9]+$/.test(key)
                    ? key
                    : (...args: unknown[]) => {
                          calls.push(
                              `${key}(${args.filter(a => typeof a !== 'object').join(',')})`,
                          );
                          if (key === 'getExtension') return has32BitIndices ? {} : null;
                          return key === 'getAttribLocation' ? 0 : null;
                      },
        },
    );
    /* test double: only the recorded methods are used */
    return gl as WebGLRenderingContext;
}

function setup(opaqueVerts: number, xluVerts: number, has32BitIndices = false) {
    const calls: string[] = [];
    const st: MeshGl = {
        gl: recordingGl(calls, has32BitIndices),
        prog: {},
        vbo: {},
        ibo: {},
        indexType: null,
        tex: {},
        loadedKey: 'g:a',
        opaqueVerts,
        xluVerts,
        atlasW: 512,
        atlasH: 512,
    };
    const canvas = { clientWidth: 400, clientHeight: 0, width: 0, height: 0 } as HTMLCanvasElement;
    const view: MeshView = {
        layer: { affine: [1, 0, 0, 0, 1, 0] } as unknown as MapLayer,
        vbW: 800,
        vbH: 600,
        angles: { yawDeg: 0, pitchDeg: 10 },
        pivotY: 0,
    };
    return { calls, st, canvas, view };
}

afterEach(() => vi.unstubAllGlobals());

describe('drawMesh', () => {
    it('MAP-02: only clears to paper when no mesh is loaded for the layer', () => {
        const { calls, st, canvas, view } = setup(10, 4);
        clearMesh(st);
        drawMesh(st, canvas, view);
        expect(calls.map(c => c.split('(')[0])).toEqual(['clearColor', 'clear']);
        /* transparent, so the themed map background shows: never a fixed light paper */
        expect(calls[0]).toBe('clearColor(0,0,0,0)');
    });

    it('sizes the canvas to its CSS box (capped DPR, fallback height) and draws opaque then blended', () => {
        vi.stubGlobal('window', { devicePixelRatio: 3 });
        const { calls, st, canvas, view } = setup(10, 4);
        drawMesh(st, canvas, view);
        expect([canvas.width, canvas.height]).toEqual([800, 1200]);
        const draws = calls.filter(c => /drawArrays|depthMask|BLEND/.test(c));
        expect(draws).toEqual([
            'depthMask(true)',
            'disable(BLEND)',
            'drawArrays(TRIANGLES,0,10)',
            'enable(BLEND)',
            'depthMask(false)',
            'drawArrays(TRIANGLES,10,4)',
            'depthMask(true)',
            'disable(BLEND)',
        ]);
        /* the pitch is clamped to 25° */
        const angles = calls.find(
            c => c.startsWith('uniform4f') && c.includes(Math.sin((25 * Math.PI) / 180).toString()),
        );
        expect(angles).toBeDefined();
    });
});

/* A mesh by hand: a quad and one translucent triangle, as a GS3D version 1 vertex list. */
function handMesh(distinct = 6) {
    const seeds = [0, 1, 2, 2, 1, 3, 3, 4, 5].map(n => Math.min(n, distinct - 1));
    const out = new Uint8Array(32 + seeds.length * 36);
    out.set([...'GS3D'].map(c => c.charCodeAt(0)));
    const view = new DataView(out.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, 6, true);
    view.setUint32(12, 3, true);
    view.setFloat32(20, 7, true);
    seeds.forEach((seed, i) => out.set(new Uint8Array(36).fill(seed + 1), 32 + i * 36));
    return out;
}

const atlas = { naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement;

describe('MAP-61: the 3D map draws GS3D version 2', () => {
    it('reads the buffers of a version 2 mesh: its vertices once, its indices apart', () => {
        const buffers = meshBuffers(indexMesh(handMesh()));
        expect([buffers.opaqueVerts, buffers.xluVerts, buffers.centerY]).toEqual([6, 3, 7]);
        expect(buffers.rawBuffer.byteLength).toBe(6 * 36);
        expect(buffers.indices).toBeInstanceOf(Uint16Array);
        expect(Array.from(buffers.indices ?? [])).toEqual([0, 1, 2, 2, 1, 3, 3, 4, 5]);
    });

    it('MAP-57: reads a version 1 mesh as before: every vertex, no indices', () => {
        const buffers = meshBuffers(handMesh());
        expect([buffers.opaqueVerts, buffers.xluVerts]).toEqual([6, 3]);
        expect(buffers.rawBuffer.byteLength).toBe(9 * 36);
        expect(buffers.indices).toBeNull();
    });

    it('MAP-59: refuses a truncated version 2 mesh, loudly', () => {
        const v2 = indexMesh(handMesh());
        for (let cut = 0; cut < v2.length; cut++) {
            expect(() => meshBuffers(v2.subarray(0, cut)), `cut at ${cut}`).toThrow(/mesh is/);
        }
    });

    it('draws the opaque indices, then the translucent ones from their byte offset', () => {
        vi.stubGlobal('window', { devicePixelRatio: 1 });
        const { calls, st, canvas, view } = setup(0, 0);
        uploadMesh(st, { ...meshBuffers(indexMesh(handMesh())), atlasBitmap: atlas }, 'g:a');
        drawMesh(st, canvas, view);
        expect(calls.filter(c => /^draw/.test(c))).toEqual([
            'drawElements(TRIANGLES,6,UNSIGNED_SHORT,0)',
            'drawElements(TRIANGLES,3,UNSIGNED_SHORT,12)',
        ]);
        expect(calls).toContain('bufferData(ELEMENT_ARRAY_BUFFER,STATIC_DRAW)');
        /* bound again for the frame: another canvas's mesh may have bound its own since */
        const frame = calls.slice(calls.indexOf('useProgram()'));
        expect(frame).toContain('bindBuffer(ELEMENT_ARRAY_BUFFER)');
    });

    it.each([
        [true, 'uniform1f(0.72)', 'NEAREST'],
        [false, 'uniform1f(1)', 'LINEAR'],
    ])('MAP-216: lifted %s draws with %s and magnifies %s', (lifted, gamma, filter) => {
        vi.stubGlobal('window', { devicePixelRatio: 1 });
        const { calls, st, canvas, view } = setup(0, 0);
        uploadMesh(st, { ...meshBuffers(handMesh()), atlasBitmap: atlas }, 'g:a');
        drawMesh(st, canvas, { ...view, lifted });
        const frame = calls.slice(calls.indexOf('useProgram()'));
        expect(frame).toContain(gamma);
        expect(frame).toContain(`texParameteri(TEXTURE_2D,TEXTURE_MAG_FILTER,${filter})`);
    });

    it('draws a version 1 mesh by arrays, with no index buffer', () => {
        vi.stubGlobal('window', { devicePixelRatio: 1 });
        const { calls, st, canvas, view } = setup(0, 0);
        uploadMesh(st, { ...meshBuffers(handMesh()), atlasBitmap: atlas }, 'g:a');
        drawMesh(st, canvas, view);
        expect(calls.filter(c => /^draw/.test(c))).toEqual([
            'drawArrays(TRIANGLES,0,6)',
            'drawArrays(TRIANGLES,6,3)',
        ]);
        expect(calls.some(c => c.includes('ELEMENT_ARRAY_BUFFER'))).toBe(false);
    });

    /* MAP-58: a mesh from 65,536 vertices takes 32-bit indices, 4 bytes each in the offset */
    const wideMesh = () => {
        /* 75,000 listed vertices, 65,536 distinct, so version 2 is the smaller */
        const list = new Uint8Array(32 + 75_000 * 36);
        list.set(handMesh().subarray(0, 32));
        const view = new DataView(list.buffer);
        view.setUint32(8, 74_994, true);
        view.setUint32(12, 6, true);
        for (let i = 0; i < 75_000; i++) view.setUint32(32 + i * 36, i % 65_536, true);
        return meshBuffers(indexMesh(list));
    };

    it('MAP-58: draws 32-bit indices where the GL takes them', () => {
        vi.stubGlobal('window', { devicePixelRatio: 1 });
        const { calls, st, canvas, view } = setup(0, 0, true);
        uploadMesh(st, { ...wideMesh(), atlasBitmap: atlas }, 'g:a');
        drawMesh(st, canvas, view);
        expect(calls.filter(c => /^draw/.test(c))).toEqual([
            'drawElements(TRIANGLES,74994,UNSIGNED_INT,0)',
            'drawElements(TRIANGLES,6,UNSIGNED_INT,299976)',
        ]);
    });

    it('MAP-58: writes 32-bit indices out as vertices where the GL cannot take them', () => {
        vi.stubGlobal('window', { devicePixelRatio: 1 });
        const { calls, st, canvas, view } = setup(0, 0, false);
        uploadMesh(st, { ...wideMesh(), atlasBitmap: atlas }, 'g:a');
        drawMesh(st, canvas, view);
        expect(calls.filter(c => /^draw/.test(c))).toEqual([
            'drawArrays(TRIANGLES,0,74994)',
            'drawArrays(TRIANGLES,74994,6)',
        ]);
    });

    it('draws the same vertices whether the mesh is indexed or not', () => {
        const v1 = handMesh();
        const indexed = meshBuffers(indexMesh(v1));
        const plain = meshBuffers(v1);
        const viaIndices = new Uint8Array(9 * 36);
        const vertices = new Uint8Array(indexed.rawBuffer);
        indexed.indices?.forEach((at, i) =>
            viaIndices.set(vertices.subarray(at * 36, at * 36 + 36), i * 36),
        );
        expect(viaIndices).toEqual(new Uint8Array(plain.rawBuffer));
    });
});
