// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { encodeHeights, decodeHeights } from '@mabelguide/sdk';
import {
    GROUND_FRAGMENT,
    WALL_CSS_PX,
    WALL_FRAGMENT,
    createHeightsGl,
    drawHeights,
    uploadHeights,
} from './heights-gl.js';
import { fakeGl } from '../testing/fakeGl.js';
import { HEIGHT_DARK, HEIGHT_LIGHT, HEIGHT_MID, HEIGHT_WALL, rgbOf } from './height-shade.js';

/* the hand-made height grid: one square, ramping from 0 to 100, and one wall */
const grid = decodeHeights(
    encodeHeights({
        triangles: [
            [0, 0, 0, 10, 0, 0, 0, 10, 100],
            [10, 0, 0, 10, 10, 100, 0, 10, 100],
        ],
        walls: [[1, 2, 3, 4, 5, 6]],
    }),
);
const view = (you: number) => ({
    you,
    reach: 900,
    part: { x: 2, y: 3, w: 5, h: 4 },
    pxW: 100,
    pxH: 80,
    pxPerCss: 2,
});

describe('MAP-67: climbing sends the card nothing but the height', () => {
    it('uploads the geometry once and each new height is a uniform and a redraw', () => {
        const f = fakeGl();
        const st = createHeightsGl(f.canvas);
        expect(st).not.toBeNull();
        if (!st) return;
        uploadHeights(st, grid);
        const uploads = f.named('bufferData').length;
        expect(uploads).toBe(2);
        for (const you of [0, 40, 100, -20]) drawHeights(st, f.canvas, view(you));
        expect(f.named('bufferData')).toHaveLength(uploads);
        const youSent = f.calls.filter(c => c[0] === 'uniform1f' && c[1] === 'u_you');
        /* each program, each frame */
        expect(youSent.map(c => c[2])).toEqual([0, 0, 40, 40, 100, 100, -20, -20]);
        expect(f.named('drawArrays').filter(c => c[1] === 'TRIANGLES')).toHaveLength(4);
    });

    it('sends the triangles and the walls as they are', () => {
        const f = fakeGl();
        const st = createHeightsGl(f.canvas);
        if (!st) throw new Error('no gl');
        uploadHeights(st, grid);
        const [ground, wall] = f.named('bufferData').map(c => c[2]);
        expect(Array.from(ground as Float32Array)).toEqual(Array.from(grid.triangles));
        expect(Array.from(wall as Float32Array)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(st.groundVertices).toBe(6);
        expect(st.walls).toBe(1);
    });
});

describe('MAP-68: the nearest floor wins', () => {
    it('tests depth with the nearer drawn over, before the ground is drawn', () => {
        const f = fakeGl();
        const st = createHeightsGl(f.canvas);
        if (!st) throw new Error('no gl');
        uploadHeights(st, grid);
        drawHeights(st, f.canvas, view(10));
        const order = f.calls.map(c => c[0]);
        const enable = order.indexOf('enable');
        expect(f.calls[enable]?.[1]).toBe('DEPTH_TEST');
        /* LEQUAL: ground so far away its depth rounds to 1 is still drawn */
        expect(f.named('depthFunc')[0]?.[1]).toBe('LEQUAL');
        expect(enable).toBeLessThan(order.indexOf('drawArrays'));
        expect(f.named('clear')).toHaveLength(1);
    });

    it('writes the depth as |d| / (|d| + reach), groundDepth’s', () => {
        expect(GROUND_FRAGMENT).toContain('gl_FragDepth = abs(d) / (abs(d) + u_reach);');
    });
});

describe('MAP-65: the shader shades as height-shade.ts does', () => {
    it.each([HEIGHT_MID, HEIGHT_LIGHT, HEIGHT_DARK])('holds the grey %s', hex => {
        const [r, g, b] = rgbOf(hex);
        expect(GROUND_FRAGMENT).toContain(`vec3(${r / 255}, ${g / 255}, ${b / 255})`);
    });

    it('takes the curve log(1 + |d| / (reach / 30)) / log(31), capped at 1', () => {
        expect(GROUND_FRAGMENT).toContain(
            'min(log(1.0 + abs(d) / (u_reach / 30.0)) / log(31.0), 1.0)',
        );
    });
});

describe('MAP-69: the walls', () => {
    it('are dropped by the shader past a fifteenth of the reach from the player', () => {
        expect(WALL_FRAGMENT).toContain('float band = u_reach / 15.0;');
        expect(WALL_FRAGMENT).toContain('max(max(v_span.x - u_you, u_you - v_span.y), 0.0) > band');
        expect(WALL_FRAGMENT).toContain('o_color = vec4(WALL * u_tint.rgb, u_tint.a);');
        expect(WALL_FRAGMENT).toContain(
            `const vec3 WALL = vec3(${rgbOf(HEIGHT_WALL)
                .map(c => c / 255)
                .join(', ')})`,
        );
    });

    it('are drawn after the ground, a strip each, with no depth test', () => {
        const f = fakeGl();
        const st = createHeightsGl(f.canvas);
        if (!st) throw new Error('no gl');
        uploadHeights(st, grid);
        drawHeights(st, f.canvas, view(10));
        const draws = f.calls.filter(c => c[0].startsWith('drawArrays'));
        expect(draws).toEqual([
            ['drawArrays', 'TRIANGLES', 0, 6],
            ['drawArraysInstanced', 'TRIANGLE_STRIP', 0, 4, 1],
        ]);
        const names = f.calls.map(c => c[0]);
        expect(f.calls[names.lastIndexOf('disable')]?.[1]).toBe('DEPTH_TEST');
    });
});

describe('MAP-91: what the canvas shows', () => {
    const drawn = () => {
        const f = fakeGl();
        const st = createHeightsGl(f.canvas);
        if (!st) throw new Error('no gl');
        uploadHeights(st, grid);
        drawHeights(st, f.canvas, view(10));
        return f;
    };

    it('is its part of the map, for the ground and the walls alike, at the size asked', () => {
        const f = drawn();
        expect(f.named('uniform4f').filter(c => c[1] === 'u_view')).toEqual([
            ['uniform4f', 'u_view', 2, 3, 5, 4],
            ['uniform4f', 'u_view', 2, 3, 5, 4],
        ]);
        /* the Outline's wall is in its own colour, whole */
        expect(f.named('uniform4f').filter(c => c[1] === 'u_tint')).toEqual([
            ['uniform4f', 'u_tint', 1, 1, 1, 1],
        ]);
        expect([f.canvas.width, f.canvas.height]).toEqual([100, 80]);
        expect(f.named('viewport')).toEqual([['viewport', 0, 0, 100, 80]]);
    });

    it('MAP-69: draws a wall as wide on the screen whatever the zoom, in device pixels', () => {
        const f = drawn();
        expect(f.named('uniform2f')).toEqual([['uniform2f', 'u_canvas', 100, 80]]);
        const half = f.calls.find(c => c[0] === 'uniform1f' && c[1] === 'u_half');
        /* half the width, two device pixels to a CSS pixel here */
        expect(half?.[2]).toBe((WALL_CSS_PX / 2) * 2);
    });

    it('reads a wall as one row of the buffer, and a ground corner as one', () => {
        const f = drawn();
        const rows = f.named('vertexAttribPointer').map(c => [c[2], c[5], c[6]]);
        expect(rows).toEqual([
            [3, 12, 0],
            [2, 24, 0],
            [2, 24, 8],
            [2, 24, 16],
        ]);
        expect(f.named('vertexAttribDivisor').map(c => c[2])).toEqual([0, 1, 1, 1]);
    });
});

describe('MAP-72: a device that cannot draw it', () => {
    it('has no WebGL2', () => {
        const canvas = Object.assign(document.createElement('canvas'), { getContext: () => null });
        expect(createHeightsGl(canvas)).toBeNull();
    });

    it('fails to compile the shaders', () => {
        expect(createHeightsGl(fakeGl({ compiles: false }).canvas)).toBeNull();
    });
});
