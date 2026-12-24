import { describe, expect, it } from 'vitest';
import {
    HEIGHTS_CELLS_MAX_BYTES,
    HEIGHTS_MAX_BYTES,
    decodeHeights,
    encodeHeights,
    heightsProblem,
} from './heights.js';

const square: number[][] = [
    [0, 0, 0, 10, 0, 0, 0, 10, 100],
    [10, 0, 0, 10, 10, 100, 0, 10, 100],
];
const wall: number[][] = [[0, 0, 10, 0, 0, 50]];
const HEADER = 20;
const named = () =>
    encodeHeights({
        triangles: square,
        walls: wall,
        triangleCells: ['hall', undefined],
        wallCells: ['tower'],
    });
const slotsAt = HEADER + (2 * 9 + 6) * 4;

describe('MAP-109: a heights file may name the cell of each triangle and wall', () => {
    it('round-trips the names and a slot a triangle and wall; 0 is no cell', () => {
        const bytes = named();
        expect(heightsProblem(bytes)).toBeNull();
        const data = decodeHeights(bytes);
        expect(data.cells?.names).toEqual(['hall', 'tower']);
        expect(Array.from(data.cells?.triangles ?? [])).toEqual([1, 0]);
        expect(Array.from(data.cells?.walls ?? [])).toEqual([2]);
        expect(Array.from(data.triangles)).toEqual(square.flat());
    });

    it('a file with no cells stays version 1 and decodes with no cells', () => {
        const bytes = encodeHeights({ triangles: square, walls: wall });
        expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(1);
        expect(decodeHeights(bytes).cells).toBeUndefined();
    });

    it('refuses a slot past the names', () => {
        const bytes = named().slice();
        new DataView(bytes.buffer).setUint16(slotsAt, 3, true);
        expect(heightsProblem(bytes)).toMatch(/slot 0 names a cell past the 2 names/);
    });

    it('refuses a name that is no cell id', () => {
        const bytes = named().slice();
        /* three slots, then the first name's length byte, then its first letter */
        bytes[slotsAt + 6 + 1] = 0x20;
        expect(heightsProblem(bytes)).toMatch(/isn't a cell id/);
    });

    it('refuses a cut-off or long cell block', () => {
        const bytes = named();
        expect(heightsProblem(bytes.slice(0, bytes.length - 1))).toMatch(/cell names|bytes inside/);
        expect(heightsProblem(new Uint8Array([...bytes, 0]))).toMatch(/length doesn't match/);
    });

    it('is refused by the writer when a list is not one a triangle', () => {
        expect(() =>
            encodeHeights({ triangles: square, walls: wall, triangleCells: ['a'] }),
        ).toThrow(/one cell/);
    });

    it('is refused by the writer when a name is no cell id', () => {
        expect(() =>
            encodeHeights({ triangles: square, walls: wall, wallCells: ['not a cell'] }),
        ).toThrow(/not a cell id/);
    });

    it('may be longer than a file with no cells, up to its own largest', () => {
        expect(HEIGHTS_CELLS_MAX_BYTES).toBeGreaterThan(HEIGHTS_MAX_BYTES);
    });
});
