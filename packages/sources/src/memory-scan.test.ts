import { describe, expect, it } from 'vitest';
import { gameMemoryOf, type MemoryReader } from './memory.js';

/* The plugin's memory view runs a signature scan once per session (issue #14). */
describe('GameMemory.scan', () => {
    it('scans the executable once and reuses the answer, and offers Mono lookups', () => {
        const code = Buffer.alloc(0x40);
        code.set([0x48, 0x8b, 0x05, 0x10, 0, 0, 0], 0x08);
        let reads = 0;
        const reader: MemoryReader = {
            pid: 1,
            exePath: '/game',
            buildId: 'b',
            isPie: false,
            moduleBase: 0x400000n,
            symbols: new Map(),
            refreshMappings: () => undefined,
            isValidRange: () => true,
            resolveSymbol: () => null,
            findModule: () => null,
            imageRegions: () => [{ start: 0x400000n, end: 0x400040n }],
            readableRegions: () => [],
            sharedReadableRegions: () => [],
            read: (address, length) => {
                reads++;
                const at = Number(address - 0x400000n);
                return at >= 0 && at + length <= code.length
                    ? code.subarray(at, at + length)
                    : null;
            },
            running: () => true,
            close: () => undefined,
        };
        const memory = gameMemoryOf(reader);
        /* a game's own memory looks Mono's classes up too, in this same process (MONO-08) */
        expect(memory.mono?.find({ a: { assembly: 'Game', name: 'A' } })).toEqual({
            kind: 'waiting',
            for: ["the game to load Unity's Mono"],
        });
        const sig = { pattern: '48 8B 05 ?? ?? ?? ??', offset: 3, kind: 'rip32' } as const;
        expect(memory.scan?.(sig)).toBe(0x40000fn + 0x10n);
        const afterFirst = reads;
        expect(memory.scan?.(sig)).toBe(0x40000fn + 0x10n);
        expect(reads).toBe(afterFirst);
        expect(() => memory.scan?.({ pattern: 'zz', kind: 'match' })).toThrow();
    });
});
