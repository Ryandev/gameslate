import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@gameslate/sdk';
import { clearMesh, drawMesh, type MeshGl, type MeshView } from './mesh-draw.js';

/* A WebGL context that records calls by name; GL constants read back as their own names. */
function recordingGl(calls: string[]): WebGLRenderingContext {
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
                          return key === 'getAttribLocation' ? 0 : null;
                      },
        },
    );
    /* test double: only the recorded methods are used */
    return gl as WebGLRenderingContext;
}

function setup(opaqueVerts: number, xluVerts: number) {
    const calls: string[] = [];
    const st: MeshGl = {
        gl: recordingGl(calls),
        prog: {},
        vbo: {},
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
