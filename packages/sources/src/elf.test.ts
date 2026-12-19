import { describe, expect, it } from 'vitest';
import { withBinaryFile, type BinaryReader } from './binary-file.js';
import {
    buildIdFromNotes,
    elfBuildId,
    parseElfFile,
    readElfBuildId,
    symbolsFromTable,
    type ElfSymbol,
} from './elf.js';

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

/* The daemon's process scan identifies every process of the player's by build id, every 1.2 s, on
 * its event loop. Parsing whole symbol tables there kept it busy for seconds a scan, so a static
 * file stalled mid-response and /healthz went unanswered (2026-12-19, the security audit's 20 s
 * stall at 393,216 bytes). */
describe('readElfBuildId', () => {
    it('gives the same build id as the full parse, and null where it does', () => {
        const id = readElfBuildId(process.execPath);
        expect(id).toMatch(/^([0-9a-f]{2})+$/);
        expect(id).toBe(parseElfFile(process.execPath)?.buildId);
        expect(readElfBuildId('/proc/self/status')).toBeNull();
        expect(readElfBuildId('/nonexistent')).toBeNull();
    }, 30_000);

    it(
        "reads the header, section table and notes, never node's symbol tables",
        { timeout: 30_000 },
        () => {
            let bytesRead = 0;
            const counted = (r: BinaryReader): BinaryReader => ({
                read: (offset, size) => {
                    bytesRead += size;
                    return r.read(offset, size);
                },
                readAtLeast: (offset, size, minBytes) => {
                    bytesRead += size;
                    return r.readAtLeast(offset, size, minBytes);
                },
            });
            const id = withBinaryFile(process.execPath, r => elfBuildId(counted(r)));
            expect(id).not.toBeNull();
            /* node's symbol tables are megabytes, so a read of them would pass the bound; its
             * section names and notes are a few kilobytes */
            expect(parseElfFile(process.execPath)?.symbols.size ?? 0).toBeGreaterThan(10_000);
            expect(bytesRead).toBeLessThan(64 * 1024);
        },
    );
});
