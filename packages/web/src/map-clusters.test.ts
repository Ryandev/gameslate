import { describe, expect, it } from 'vitest';
import { clearOfPins, clusterPins, type PinPoint } from './map-clusters.js';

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

    it.each([
        ['far from every kept pin: stays', bubble(50, 50), [{ u: 0, v: 0 }], { u: 50, v: 50 }],
        [
            'on top of a kept pin: moves straight up',
            bubble(10, 10),
            [{ u: 10, v: 10 }],
            { u: 10, v: 4 },
        ],
        [
            'beside a kept pin: moves straight away from it',
            bubble(12, 10),
            [{ u: 10, v: 10 }],
            { u: 16, v: 10 },
        ],
        ['exactly at the clearance: stays', bubble(16, 10), [{ u: 10, v: 10 }], { u: 16, v: 10 }],
    ])('%s', (_name, cluster, kept, expected) => {
        const [moved] = clearOfPins([cluster], kept, 6);
        expect(moved).toEqual({ ids: ['a', 'b', 'c'], ...expected });
    });
});
