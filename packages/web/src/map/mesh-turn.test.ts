import { describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { drawMesh, type MeshGl, type MeshView } from './mesh-draw.js';
import { turnPadding } from './mesh-turn.js';

describe('MAP-631: a turned 3D floor is drawn whole', () => {
    it('a floor that is not turned needs no larger canvas', () => {
        expect(turnPadding(200, 150, 0, 90)).toEqual({ x: 0, y: 0 });
        expect(turnPadding(200, 150, 180, 90)).toEqual({ x: 0, y: 0 });
    });

    it('turned 45 degrees, the padding holds the corners the straight box would cut off', () => {
        const { x, y } = turnPadding(390, 292, 45, 90);
        /* a turned rectangle reaches (w + h) / 2 / sqrt 2 from the middle along each axis */
        const reach = (390 + 292) / 2 / Math.SQRT2;
        expect(390 * (0.5 + x)).toBeGreaterThanOrEqual(reach);
        expect(292 * (0.5 + y)).toBeGreaterThanOrEqual(reach);
        /* and not a canvas much larger than that: under a step too much */
        expect(390 * (0.5 + x)).toBeLessThan(reach + 390 * 0.05);
    });

    it('a flatter pitch squashes the depth, so needs less below and above', () => {
        expect(turnPadding(200, 150, 45, 30).y).toBeLessThan(turnPadding(200, 150, 45, 90).y);
    });

    it('the padding moves in steps, not on every degree', () => {
        const steps = new Set<number>();
        for (let yaw = 0; yaw <= 90; yaw += 0.5) steps.add(turnPadding(200, 150, yaw, 90).x);
        expect(steps.size).toBeLessThan(15);
    });

    it('draws on a canvas larger than its box by the padding, and tells the shader', () => {
        vi.stubGlobal('window', { devicePixelRatio: 1 });
        const uniforms: number[][] = [];
        const gl: unknown = new Proxy(
            {},
            {
                get: (_t, key: string) =>
                    /^[A-Z_0-9]+$/.test(key)
                        ? key
                        : (...args: unknown[]) => {
                              if (key === 'getUniformLocation') return args[1];
                              if (key === 'uniform2f' && args[0] === 'u_view_pad')
                                  uniforms.push(args.slice(1).map(Number));
                              return key === 'getAttribLocation' ? 0 : null;
                          },
            },
        );
        const st: MeshGl = {
            /* test double: only the recorded methods are used */
            gl: gl as WebGLRenderingContext,
            prog: {},
            vbo: {},
            ibo: {},
            indexType: null,
            tex: {},
            loadedKey: 'g:a',
            opaqueVerts: 6,
            xluVerts: 0,
            atlasW: 64,
            atlasH: 64,
        };
        const style = { position: '', left: '', top: '', width: '', height: '' };
        const box = { w: 400, h: 300, clientWidth: 400, clientHeight: 300 };
        const canvas = {
            parentElement: box,
            style,
            get clientWidth() {
                return (box.w * (style.width ? parseFloat(style.width) : 100)) / 100;
            },
            get clientHeight() {
                return (box.h * (style.height ? parseFloat(style.height) : 100)) / 100;
            },
            width: 0,
            height: 0,
        } as unknown as HTMLCanvasElement;
        const view: MeshView = {
            layer: { affine: [1, 0, 0, 0, 1, 0] } as unknown as MapLayer,
            vbW: 200,
            vbH: 150,
            angles: { yawDeg: 0, pitchDeg: 90 },
            pivotY: 0,
        };
        drawMesh(st, canvas, view);
        expect([canvas.width, canvas.height, style.width]).toEqual([400, 300, '']);
        expect(uniforms.at(-1)).toEqual([0, 0]);

        drawMesh(st, canvas, { ...view, angles: { yawDeg: 45, pitchDeg: 90 } });
        const pad = turnPadding(200, 150, 45, 90);
        expect(canvas.width).toBe(Math.round(400 * (1 + 2 * pad.x)));
        expect(canvas.height).toBe(Math.round(300 * (1 + 2 * pad.y)));
        expect(style.left).toBe(`${-100 * pad.x}%`);
        expect(uniforms.at(-1)?.[0]).toBeCloseTo(200 * pad.x);
        expect(uniforms.at(-1)?.[1]).toBeCloseTo(150 * pad.y);

        /* MAP-631: the box resized with no new angle (a turned iPad): the canvas follows by itself */
        drawMesh(st, canvas, { ...view, angles: { yawDeg: 45, pitchDeg: 90 } });
        const turned = style.width;
        box.w = 800;
        box.clientWidth = 800;
        expect(style.width).toBe(turned);
        expect(canvas.clientWidth).toBeCloseTo(800 * (1 + 2 * pad.x));
        box.w = 400;
        box.clientWidth = 400;

        drawMesh(st, canvas, view);
        expect([canvas.width, canvas.height, style.width, style.left]).toEqual([400, 300, '', '']);
        vi.unstubAllGlobals();
    });
});
