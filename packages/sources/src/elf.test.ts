import { describe, expect, it } from 'vitest';
import { buildIdFromNotes, parseElfFile, symbolsFromTable, type ElfSymbol } from './elf.js';

function note(owner: string, type: number, desc: number[]): Buffer {
    const name = Buffer.from(owner + '\0');
    const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
    const head = Buffer.alloc(12);
    head.writeUInt32LE(name.length, 0);
    head.writeUInt32LE(desc.length, 4);
    head.writeUInt32LE(type, 8);
    return Buffer.concat([head, pad(name), pad(Buffer.from(desc))]);
}

describe('buildIdFromNotes', () => {
    it('finds the GNU build id after other notes', () => {
        const notes = Buffer.concat([
            note('GNU', 1, [0, 0, 0, 0]),
            note('GNU', 3, [0xde, 0xad, 0xbe, 0xef]),
        ]);
        expect(buildIdFromNotes(notes)).toBe('deadbeef');
    });
    it('ignores other owners and truncated notes', () => {
        expect(buildIdFromNotes(note('Go', 3, [1, 2]))).toBeNull();
        expect(buildIdFromNotes(note('GNU', 3, [1, 2, 3, 4]).subarray(0, 18))).toBeNull();
    });
});

describe('symbolsFromTable', () => {
    it('reads named, non-zero symbols', () => {
        const strings = Buffer.from('\0gSaveContext\0zero\0');
        const sym = (name: number, value: bigint, size: bigint) => {
            const b = Buffer.alloc(24);
            b.writeUInt32LE(name, 0);
            b.writeBigUInt64LE(value, 8);
            b.writeBigUInt64LE(size, 16);
            return b;
        };
        const out = new Map<string, ElfSymbol>();
        symbolsFromTable(
            Buffer.concat([sym(0, 0n, 0n), sym(1, 0x1234n, 0x1450n), sym(14, 0n, 4n)]),
            strings,
            24,
            out,
        );
        expect([...out]).toEqual([['gSaveContext', { value: 0x1234n, size: 0x1450 }]]);
    });
});

describe('parseElfFile', () => {
    it('reads the running node binary: PIE flag, a hex build id, symbols', () => {
        const info = parseElfFile(process.execPath);
        expect(info).not.toBeNull();
        expect(info?.buildId ?? '').toMatch(/^([0-9a-f]{2})*$/);
        expect(typeof info?.isPie).toBe('boolean');
        /* reads the whole node binary (about 100 MB) and its symbol table: room for a loaded
         * machine, not a budget (testing.md, "Time under load") */
    }, 30_000);
    it('a non-ELF or missing file is null', () => {
        expect(parseElfFile('/proc/self/status')).toBeNull();
        expect(parseElfFile('/nonexistent')).toBeNull();
    });
});
