import { describe, expect, it } from 'vitest';
import { clearOfPins, clusterPins, spreadApart, type PinPoint } from './map-clusters.js';

const pin = (id: string, u: number, v: number, keep = false): PinPoint => ({ id, u, v, keep });

describe('clusterPins', () => {
    it('groups three or more pins within the radius, at their centroid', () => {
        const clusters = clusterPins([pin('a', 0, 0), pin('b', 4, 0), pin('c', 2, 3)], 5);
        expect(clusters).toEqual([{ ids: ['a', 'b', 'c'], u: 2, v: 1 }]);
    });

    it('leaves pairs and far-apart pins alone', () => {
        expect(clusterPins([pin('a', 0, 0), pin('b', 1, 0)], 5)).toEqual([]);
        expect(clusterPins([pin('a', 0, 0), pin('b', 20, 0), pin('c', 40, 0)], 5)).toEqual([]);
    });

    it('never groups pins that must stay visible', () => {
        const pins = [pin('a', 0, 0), pin('key', 1, 0, true), pin('b', 2, 0), pin('c', 0, 2)];
        expect(clusterPins(pins, 5)[0]?.ids).toEqual(['a', 'b', 'c']);
        expect(
            clusterPins([pin('a', 0, 0), pin('k1', 1, 0, true), pin('k2', 2, 0, true)], 5),
        ).toEqual([]);
    });

    it('finds neighbours across grid cells, and puts each pin in one group only', () => {
        const pins = [pin('a', 4.9, 4.9), pin('b', 5.1, 5.1), pin('c', 5.1, 4.9), pin('d', 9.5, 5)];
        const clusters = clusterPins(pins, 1);
        expect(clusters.map(c => c.ids)).toEqual([['a', 'c', 'b']]);
        const seen = clusters.flatMap(c => c.ids);
        expect(new Set(seen).size).toBe(seen.length);
    });

    it('does nothing with no usable radius', () => {
        expect(clusterPins([pin('a', 0, 0), pin('b', 0, 0), pin('c', 0, 0)], 0)).toEqual([]);
    });
});

/* ui-polish-notes item 1: E1M1's count bubbles sat on the secret pins beside them */
describe('clearOfPins', () => {
    const bubble = (u: number, v: number) => ({ ids: ['a', 'b', 'c'], u, v });
    type Spot = { u: number; v: number };

    it.each<[string, Spot, Spot[], Spot]>([
        ['far from every kept pin: stays', { u: 50, v: 50 }, [{ u: 0, v: 0 }], { u: 50, v: 50 }],
        [
            'on top of a kept pin: moves straight up',
            { u: 10, v: 10 },
            [{ u: 10, v: 10 }],
            { u: 10, v: 4 },
        ],
        [
            'beside a kept pin: moves straight away from it',
            { u: 12, v: 10 },
            [{ u: 10, v: 10 }],
            { u: 16, v: 10 },
        ],
        ['exactly at the clearance: stays', { u: 16, v: 10 }, [{ u: 10, v: 10 }], { u: 16, v: 10 }],
        /* review fix: pushed off the first pin, a single pass left it 4 from the second */
        [
            'between two kept pins: the nearest spot clear of both',
            { u: 12, v: 10 },
            [
                { u: 10, v: 10 },
                { u: 20, v: 10 },
            ],
            { u: 12, v: 4 },
        ],
        [
            'kept pins all around: stays on its centroid, under them',
            { u: 0, v: 0 },
            /* a 5×5 grid 6 apart, -12..12: no point within twice the clearance is 6 from all */
            Array.from({ length: 25 }, (_, i) => ({
                u: (i % 5) * 6 - 12,
                v: Math.floor(i / 5) * 6 - 12,
            })),
            { u: 0, v: 0 },
        ],
    ])('%s', (_name, at, kept, drawn) => {
        const [placed] = clearOfPins([bubble(at.u, at.v)], kept, 6);
        expect(placed?.drawn.u).toBeCloseTo(drawn.u, 9);
        expect(placed?.drawn.v).toBeCloseTo(drawn.v, 9);
        /* the centroid stays, so a tap still zooms to the members */
        expect(placed).toMatchObject(bubble(at.u, at.v));
    });
});

describe('spreadApart', () => {
    const at = (id: string, u: number, v: number) => ({ id, u, v });

    it('MAP-514: parts two along their own line, half the lack each, and leaves the rest', () => {
        const moved = spreadApart([at('a', 10, 10), at('b', 10, 14), at('far', 50, 50)], 10);
        expect([...moved]).toEqual([
            ['a', { u: 10, v: 7 }],
            ['b', { u: 10, v: 17 }],
        ]);
    });

    it('MAP-514: parts two on one spot, and a knot of three', () => {
        const pair = spreadApart([at('a', 5, 5), at('b', 5, 5)], 10);
        expect(pair.get('a')).toEqual({ u: 0, v: 5 });
        expect(pair.get('b')).toEqual({ u: 10, v: 5 });
        const knot = [...spreadApart([at('a', 0, 0), at('b', 4, 0), at('c', 2, 3)], 10).values()];
        expect(knot).toHaveLength(3);
        for (const [i, a] of knot.entries())
            for (const b of knot.slice(i + 1))
                expect(Math.max(Math.abs(a.u - b.u), Math.abs(a.v - b.v))).toBeGreaterThan(9.5);
    });

    it('MAP-514: parts a diagonal pair until their corners are clear', () => {
        const moved = spreadApart([at('a', 0, 0), at('b', 7, 8)], 10);
        const [a, b] = [moved.get('a'), moved.get('b')];
        expect(Math.max((b?.u ?? 0) - (a?.u ?? 0), (b?.v ?? 0) - (a?.v ?? 0))).toBeCloseTo(10);
        expect(a?.u).toBeCloseTo(-0.875);
        expect(a?.v).toBeCloseTo(-1);
    });

    it('MAP-514: moves only the other one beside a fixed point, and neither of two fixed', () => {
        const a = { ...at('a', 10, 10), fixed: true };
        expect([...spreadApart([a, at('b', 10, 14)], 10)]).toEqual([['b', { u: 10, v: 20 }]]);
        expect([...spreadApart([at('b', 10, 14), a], 10)]).toEqual([['b', { u: 10, v: 20 }]]);
        expect(spreadApart([a, { ...at('b', 10, 14), fixed: true }], 10).size).toBe(0);
    });

    it('MAP-514: moves nothing that is far enough apart', () => {
        expect(spreadApart([at('a', 0, 0), at('b', 10, 0)], 10).size).toBe(0);
    });
});
