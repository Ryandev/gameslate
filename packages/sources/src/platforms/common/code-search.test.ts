import { describe, expect, it } from 'vitest';
import { codeHits, distinctBases, oneBase, regionsAtLeast } from './code-search.js';
import type { MemoryRegion, ProcessMemory } from './console-memory.js';

const needle = Uint8Array.from({ length: 64 }, (_, i) => (i * 29 + 3) & 0xff);

/* one region of `bytes` at `start`, readable */
function memoryOf(start: bigint, bytes: Uint8Array): ProcessMemory {
    return {
        regions: () => [{ start, end: start + BigInt(bytes.length) }],
        read: (address, length) => {
            const at = Number(address - start);
            return at >= 0 && at + length <= bytes.length ? bytes.subarray(at, at + length) : null;
        },
    };
}

describe('codeHits', () => {
    it('finds the code at word-aligned addresses only', () => {
        const bytes = new Uint8Array(0x1000);
        bytes.set(needle, 0x100);
        bytes.set(needle, 0x201);
        const mem = memoryOf(0x10000n, bytes);
        const region = { start: 0x10000n, end: 0x11000n };
        expect(codeHits(mem, region, needle).map(h => h.at)).toEqual([0x10100n]);
    });

    /* Review fix: the search went on 4 bytes past a misaligned match, as if it were aligned, and
     * stepped over an aligned copy starting 2 bytes later (the worker resumes 1 byte on). */
    it('finds an aligned copy that overlaps a misaligned match', () => {
        const repeating = Uint8Array.from({ length: 64 }, (_, i) => (i % 2 === 0 ? 1 : 2));
        const bytes = new Uint8Array(0x1000);
        for (let i = 0; i < 66; i++) bytes[0x102 + i] = i % 2 === 0 ? 1 : 2;
        const mem = memoryOf(0x10000n, bytes);
        const region = { start: 0x10000n, end: 0x11000n };
        expect(codeHits(mem, region, repeating).map(h => h.at)).toEqual([0x10104n]);
    });

    /* chunks overlapped by 64 bytes, so a longer needle across a chunk's end was missed */
    it('finds a needle longer than an anchor across the 16 MB chunk boundary', () => {
        const chunk = 16 * 1024 * 1024;
        const long = Uint8Array.from({ length: 256 }, (_, i) => (i * 13 + 7) & 0xff);
        const bytes = new Uint8Array(chunk + 0x1000);
        bytes.set(long, chunk - 128);
        const mem = memoryOf(0n, bytes);
        const region = { start: 0n, end: BigInt(bytes.length) };
        expect(codeHits(mem, region, long).map(h => h.at)).toEqual([BigInt(chunk - 128)]);
    });

    it('throws rather than skip memory it could not read', () => {
        const mem: ProcessMemory = { regions: () => [], read: () => null };
        expect(() => codeHits(mem, { start: 0n, end: 0x1000n }, needle)).toThrow(/could not read/);
    });
});

describe('regionsAtLeast', () => {
    it('keeps the regions that can hold the RAM', () => {
        const mem: ProcessMemory = {
            regions: () => [
                { start: 0n, end: 0x100n },
                { start: 0x1000n, end: 0x1200n },
            ],
            read: () => null,
        };
        expect(regionsAtLeast(mem, 0x200)).toEqual([{ start: 0x1000n, end: 0x1200n }]);
    });
});

describe('distinctBases', () => {
    const shared = (id: string, fileOffset: bigint, start: bigint): MemoryRegion => ({
        start,
        end: start + 0x200000n,
        shared: { id, fileOffset },
    });

    it('keeps one base per rw-s backing offset, and independent copies apart', () => {
        const mirrorA = shared('00:01:7', 0n, 0x1000000n);
        const mirrorB = shared('00:01:7', 0n, 0x3000000n);
        const otherFile = shared('00:01:8', 0n, 0x5000000n);
        const anon: MemoryRegion = { start: 0x7000000n, end: 0x7200000n };
        expect(
            distinctBases([
                { base: 0x1000000n, region: mirrorA },
                { base: 0x3000000n, region: mirrorB },
                { base: 0x5000000n, region: otherFile },
                { base: 0x7000000n, region: anon },
                { base: 0x7000000n, region: anon },
            ]),
        ).toEqual([0x1000000n, 0x5000000n, 0x7000000n]);
    });

    it('tells mirrors of different offsets into one file apart', () => {
        const low = shared('00:01:7', 0n, 0x1000000n);
        const high = shared('00:01:7', 0x200000n, 0x3000000n);
        expect(
            distinctBases([
                { base: 0x1000000n, region: low },
                { base: 0x3000000n, region: high },
            ]),
        ).toEqual([0x1000000n, 0x3000000n]);
    });
});

describe('oneBase', () => {
    it('is the one base, null for none, and refuses to choose between two', () => {
        expect(oneBase([5n])).toBe(5n);
        expect(oneBase([])).toBeNull();
        expect(() => oneBase([5n, 9n])).toThrow(/in 2 places/);
    });
});
