import { describe, expect, it } from 'vitest';
import { accessSizeOf } from './access-size.js';

describe('accessSizeOf', () => {
    it.each([
        ['1', 1],
        ['2', 2],
        ['4', 4],
    ] as const)('reads %s as %i bytes', (digit, size) => {
        expect(accessSizeOf(digit)).toBe(size);
    });
});
