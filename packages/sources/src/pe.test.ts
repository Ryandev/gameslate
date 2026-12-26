import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePeBytes, parsePeFile, parseRsds, rvaToFileOffset } from './pe.js';
import { fakePe } from './testing/fake-pe.js';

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

describe('parsePeFile', () => {
    it('parses PE32+ (x86_64) headers and RSDS CodeView GUID deterministically', () => {
        const tmpPe = path.join(os.tmpdir(), `gs-test-pe64-${Date.now()}.exe`);
        const buf = Buffer.alloc(0x600, 0);
        // MZ header + e_lfanew = 0x80
        buf.writeUInt16LE(0x5a4d, 0);
        buf.writeUInt32LE(0x80, 0x3c);
        // PE\0\0 + COFF header (x86_64 = 0x8664, 1 section, optHeaderSize = 0xf0)
        buf.writeUInt32LE(0x00004550, 0x80);
        buf.writeUInt16LE(0x8664, 0x84);
        buf.writeUInt16LE(1, 0x86);
        buf.writeUInt32LE(0x65000000, 0x88);
        buf.writeUInt16LE(0xf0, 0x94);
        // Optional header PE32+ (0x20b), ImageBase = 0x140000000, SizeOfImage = 0x430c000, NumberOfRvaAndSizes = 16
        const opt = 0x98;
        buf.writeUInt16LE(0x020b, opt);
        buf.writeBigUInt64LE(0x140000000n, opt + 24);
        buf.writeUInt32LE(0x0430c000, opt + 56);
        buf.writeUInt32LE(16, opt + 108);
        // DataDirectory[6] = Debug Directory at RVA 0x1000, size 28
        buf.writeUInt32LE(0x1000, opt + 112 + 6 * 8);
        buf.writeUInt32LE(28, opt + 112 + 6 * 8 + 4);
        // Section 0 (.rdata) mapping RVA 0x1000 -> file offset 0x400, size 0x200
        const sec = opt + 0xf0;
        buf.write('.rdata', sec, 'ascii');
        buf.writeUInt32LE(0x200, sec + 8);
        buf.writeUInt32LE(0x1000, sec + 12);
        buf.writeUInt32LE(0x200, sec + 16);
        buf.writeUInt32LE(0x400, sec + 20);
        // IMAGE_DEBUG_DIRECTORY at file offset 0x400 (Type = 2 = CodeView, SizeOfData = 32, PointerToRawData = 0x440)
        buf.writeUInt32LE(2, 0x400 + 12);
        buf.writeUInt32LE(32, 0x400 + 16);
        buf.writeUInt32LE(0x1040, 0x400 + 20);
        buf.writeUInt32LE(0x440, 0x400 + 24);
        // RSDS record at 0x440 with TS2's exact 16-byte GUID
        buf.write('RSDS', 0x440, 'ascii');
        Buffer.from('8a9aa6d976cb69489e87c4330cf86369', 'hex').copy(buf, 0x444);
        buf.writeUInt32LE(1, 0x454);
        buf.write('ts2.pdb\0', 0x458, 'ascii');

        fs.writeFileSync(tmpPe, buf);
        try {
            const info = parsePeFile(tmpPe);
            expect(info).not.toBeNull();
            expect(info!.is64Bit).toBe(true);
            expect(info!.imageBase).toBe(0x140000000n);
            expect(info!.buildId).toBe('8a9aa6d976cb69489e87c4330cf86369');
            expect(info!.pdbPath).toBe('ts2.pdb');
        } finally {
            fs.rmSync(tmpPe, { force: true });
        }
    });
});

describe('parsePeBytes', () => {
    it('WINGAME-05: reads the build id from bytes already read, as the file parse does', () => {
        const bytes = fakePe('8a9aa6d976cb69489e87c4330cf86369');
        expect(parsePeBytes(bytes)?.buildId).toBe('8a9aa6d976cb69489e87c4330cf86369');
    });

    it('WINGAME-05: bytes that are no PE, or end in the headers, give null and never throw', () => {
        expect(parsePeBytes(Buffer.from('not a program'))).toBeNull();
        expect(
            parsePeBytes(fakePe('8a9aa6d976cb69489e87c4330cf86369').subarray(0, 0x90)),
        ).toBeNull();
        expect(parsePeBytes(Buffer.alloc(0))).toBeNull();
    });
});
