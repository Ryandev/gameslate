import { describe, expect, it } from 'vitest';
import { parseRsds, rvaToFileOffset } from './pe.js';

function section(
    virtualSize: number,
    virtualAddr: number,
    rawSize: number,
    rawPtr: number,
): Buffer {
    const b = Buffer.alloc(40);
    b.writeUInt32LE(virtualSize, 8);
    b.writeUInt32LE(virtualAddr, 12);
    b.writeUInt32LE(rawSize, 16);
    b.writeUInt32LE(rawPtr, 20);
    return b;
}

describe('rvaToFileOffset', () => {
    const table = Buffer.concat([
        section(0x1000, 0x1000, 0x800, 0x400),
        section(0x2000, 0x2000, 0x2000, 0xc00),
    ]);
    it.each([
        [0x1010, 0x410],
        [0x2500, 0x1100],
        [0x1900, null], // in the section's memory but past its raw data (zero-filled .bss-like tail)
        [0x9000, null],
    ])('%i → %s', (rva, offset) => {
        expect(rvaToFileOffset(table, 2, rva)).toBe(offset);
    });
});

describe('parseRsds', () => {
    it('reads the PDB GUID and path', () => {
        const cv = Buffer.concat([
            Buffer.from('RSDS'),
            Buffer.from('8a9aa6d976cb69489e87c4330cf86369', 'hex'),
            Buffer.alloc(4),
            Buffer.from('ts2.pdb\0junk'),
        ]);
        expect(parseRsds(cv)).toEqual({
            buildId: '8a9aa6d976cb69489e87c4330cf86369',
            pdbPath: 'ts2.pdb',
        });
    });
    it('anything else is null', () => {
        expect(parseRsds(Buffer.from('NB10' + '\0'.repeat(30)))).toBeNull();
    });
});
