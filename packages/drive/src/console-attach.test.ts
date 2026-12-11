import { Bytes } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { peekValue } from './console-attach.js';

describe('peekValue', () => {
    const bytes = new Bytes(Uint8Array.from([0xfe, 0x01, 0x02, 0x80]));
    it.each([
        [1, 'big', -2],
        [1, 'little', -2],
        [2, 'big', -511],
        [2, 'little', 0x01fe],
        [4, 'big', -0x1fefd80],
        [4, 'little', -0x7ffdfe02],
    ] as const)('reads %i bytes %s-endian', (size, byteOrder, value) => {
        expect(peekValue(bytes, size, byteOrder)).toBe(value);
    });
});
