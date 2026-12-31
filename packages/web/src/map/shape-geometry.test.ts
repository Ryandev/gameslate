import { describe, expect, it } from 'vitest';
import type { VectorShape } from './floorplan.js';
import { boxOf, shapeCovers } from './shape-geometry.js';

/* where a drawing's shapes are: SPOILERS-85's room at a point, MISSIONS-75's box round the rooms */

const shape = (kind: VectorShape['kind'], attrs: Record<string, string>): VectorShape => ({
    kind,
    attrs,
    paint: {},
});
const path = (d: string) => shape('path', { d });

describe('SPOILERS-85: what a shape covers is what its fill covers', () => {
    it.each([
        ['the first of two loops', 'M0 0H10V10H0Z M50 50H60V60H50Z', [5, 5], true],
        ['the second of two loops', 'M0 0H10V10H0Z M50 50H60V60H50Z', [55, 55], true],
        ['between two loops', 'M0 0H10V10H0Z M50 50H60V60H50Z', [30, 30], false],
        ['two loops, one over the other', 'M0 0H40V40H0Z M10 10H30V30H10Z', [20, 20], true],
        ['a hole, drawn the other way', 'M0 0H40V40H0Z M10 10V30H30V10Z', [20, 20], false],
        ['round the hole', 'M0 0H40V40H0Z M10 10V30H30V10Z', [5, 20], true],
        [
            'after a closed loop, from where it began',
            'm10 10h10v10h-10z m50 50h10v10h-10z',
            [65, 65],
            true,
        ],
        ['a curve says nothing', 'M0 0 C 10 0 20 10 20 20 L0 20 Z', [5, 15], false],
    ])('SPOILERS-85: %s', (_, d, [u = NaN, v = NaN], want) => {
        expect(shapeCovers(path(d), u, v)).toBe(want);
    });

    it('SPOILERS-85: a rect and a circle hold what is in them, a line and an open line nothing', () => {
        expect(
            shapeCovers(shape('rect', { x: '5', y: '5', width: '10', height: '10' }), 6, 6),
        ).toBe(true);
        expect(shapeCovers(shape('circle', { cx: '5', cy: '5', r: '2' }), 5, 6)).toBe(true);
        expect(shapeCovers(shape('circle', { cx: '5', cy: '5', r: '2' }), 6.9, 6.9)).toBe(false);
        expect(shapeCovers(shape('line', { x1: '0', y1: '0', x2: '9', y2: '9' }), 5, 5)).toBe(
            false,
        );
        expect(shapeCovers(shape('polyline', { points: '0,0 9,0 9,9 0,9' }), 5, 5)).toBe(false);
    });
});

describe('MISSIONS-75: the box round some shapes', () => {
    it('MISSIONS-75: every kind of shape counts', () => {
        expect(
            boxOf([
                shape('rect', { x: '20', y: '30', width: '10', height: '10' }),
                shape('circle', { cx: '50', cy: '50', r: '5' }),
                shape('line', { x1: '10', y1: '40', x2: '20', y2: '70' }),
                shape('polygon', { points: '30,20 40,20 40,25' }),
                path('M60 60h5v-30 M70 65V66'),
            ]),
        ).toEqual({ left: 10, top: 20, right: 70, bottom: 70 });
    });

    it('MISSIONS-75: no shape, or a curve among them, has none', () => {
        expect(boxOf([])).toBeNull();
        expect(boxOf([path('M0 0H10'), path('M0 0 C 10 0 20 10 20 20')])).toBeNull();
    });
});
