import { describe, expect, it } from 'vitest';
import { extractLoopsFromTris, simplifyLoop } from './loops.js';

describe('extractLoopsFromTris', () => {
    it('merges two triangles of a square into one outline loop', () => {
        const loops = extractLoopsFromTris([
            [
                [0, 0],
                [2, 0],
                [2, 2],
            ],
            [
                [0, 0],
                [2, 2],
                [0, 2],
            ],
        ]);
        expect(loops).toHaveLength(1);
        expect(new Set(loops[0]?.map(([x, z]) => `${x},${z}`))).toEqual(
            new Set(['0,0', '2,0', '2,2', '0,2']),
        );
    });

    it('drops slivers and loops under the minimum area', () => {
        expect(
            extractLoopsFromTris([
                [
                    [0, 0],
                    [0.5, 0],
                    [0, 0.5],
                ],
            ]),
        ).toEqual([]);
    });
});

describe('simplifyLoop', () => {
    it('removes a collinear midpoint', () => {
        const out = simplifyLoop([
            [0, 0],
            [1, 0],
            [2, 0],
            [2, 2],
            [0, 2],
        ]);
        expect(out).toEqual([
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
        ]);
    });
});
