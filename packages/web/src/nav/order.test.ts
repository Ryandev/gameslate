import { describe, expect, it } from 'vitest';
import { orderStops } from './order.js';

type P = readonly [number, number];
const euclid = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const total = (start: P, order: readonly P[]) =>
    order.reduce((sum, p, i) => sum + euclid(i === 0 ? start : order[i - 1], p), 0);

describe('orderStops', () => {
    it('visits stops along a line in order, whatever order they came in', () => {
        const stops: P[] = [
            [30, 0],
            [10, 0],
            [40, 0],
            [20, 0],
        ];
        expect(orderStops<P>([0, 0], stops, euclid)).toEqual([
            [10, 0],
            [20, 0],
            [30, 0],
            [40, 0],
        ]);
    });

    it('fixes a nearest-first detour with 2-opt', () => {
        /* nearest-first from the origin zigzags; the best open path sweeps one side then the other */
        const start: P = [0, 0];
        const stops: P[] = [
            [1, 0],
            [-2, 0],
            [3, 0],
            [-4, 0],
            [5, 0],
        ];
        const order = orderStops(start, stops, euclid);
        expect(total(start, order)).toBeLessThanOrEqual(
            total(start, [
                [1, 0],
                [3, 0],
                [5, 0],
                [-2, 0],
                [-4, 0],
            ]) + 1e-9,
        );
        expect(new Set(order)).toEqual(new Set(stops));
    });

    it('uses the given distance (e.g. walking round walls), not straight lines', () => {
        const start: P = [0, 0];
        const near: P = [1, 0];
        const far: P = [5, 0];
        /* a wall makes `near` a long walk */
        const walk = (a: P, b: P) => (a === near || b === near ? 100 : euclid(a, b));
        expect(orderStops(start, [near, far], walk)[0]).toBe(far);
    });
});
