import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryRegion, ProcessMemory } from './console-memory.js';
import { MAX_SEARCH_HITS, memoryJob, MemorySearches, searchJob } from './ram-search.js';

/* A search runs in a worker; under the full suite's load it can take longer than waitFor's 1 s default
 * (2026-12-04: ENOENT reported after 1371 ms). The answer is the same, just later. */
const SEARCH_WAIT = { timeout: 5000 };

describe('MemorySearches', () => {
    it("reports a search that couldn't read the memory", async () => {
        const searches = new MemorySearches();
        const job = () =>
            searchJob('/nonexistent/mem', [{ start: 0n, end: 16n }], new Uint8Array([1]));
        expect(searches.hits('k', job)).toBe('pending');
        await vi.waitFor(
            () => expect(() => searches.hits('k', job)).toThrow(/ENOENT/),
            SEARCH_WAIT,
        );
    });

    /* Review fix: results for emulators that exited without attaching were kept forever. */
    it('drops expired results when asked for another', async () => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        const job = () =>
            searchJob('/nonexistent/mem', [{ start: 0n, end: 16n }], new Uint8Array([1]));
        searches.hits('gone', job);
        await vi.waitFor(
            () => expect(() => searches.hits('gone', job)).toThrow(/ENOENT/),
            SEARCH_WAIT,
        );
        expect(searches.size).toBe(1);
        now += 5000;
        searches.hits('other', job);
        expect(searches.size).toBe(1);
    });

    /* Regression: a needle of zeros matched all through mednafen_psx_hw's gigabytes, and the
     * hits filled the launch wrapper's 4 GB heap (Vagrant Story, 2026-12-12). The hits a search
     * keeps are bounded, and the search says why it gave up. */
    it('gives up on a needle found in more places than a game could be', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-search-'));
        const memPath = path.join(dir, 'mem');
        const bytes = (MAX_SEARCH_HITS + 1) * 4 + 64;
        fs.writeFileSync(memPath, new Uint8Array(bytes));
        try {
            const searches = new MemorySearches();
            const job = () =>
                searchJob(memPath, [{ start: 0n, end: BigInt(bytes) }], new Uint8Array(64));
            expect(searches.hits('zeros', job)).toBe('pending');
            await vi.waitFor(
                () =>
                    expect(() => searches.hits('zeros', job)).toThrow(
                        `the game's code was found in more than ${MAX_SEARCH_HITS} places in the emulator's memory`,
                    ),
                SEARCH_WAIT,
            );
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    it('reports every place a needle is found, up to the bound', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-search-'));
        const memPath = path.join(dir, 'mem');
        const bytes = MAX_SEARCH_HITS * 4 + 60;
        fs.writeFileSync(memPath, new Uint8Array(bytes));
        try {
            const searches = new MemorySearches();
            const job = () =>
                searchJob(memPath, [{ start: 0n, end: BigInt(bytes) }], new Uint8Array(64));
            searches.hits('zeros', job);
            await vi.waitFor(() => {
                const hits = searches.hits('zeros', job);
                expect(hits === 'pending' ? hits : hits.length).toBe(MAX_SEARCH_HITS);
            }, SEARCH_WAIT);
        } finally {
            fs.rmSync(dir, { recursive: true });
        }
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): kept by Date.now, a game's
     * RAM searched for a moment looked unfound for seconds. Here the wall clock moves 10 s a
     * reading and the monotonic one a millisecond. */
    it('ages its searches on a clock the wall clock stepping does not move', () => {
        let wall = Date.now();
        let monotonic = 0;
        const steps = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        const ticks = vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        try {
            const searches = new MemorySearches();
            searches.emptyFor('k');
            /* a few readings later: a few milliseconds, not tens of seconds */
            expect(searches.emptyFor('k')).toBeLessThan(10);
        } finally {
            steps.mockRestore();
            ticks.mockRestore();
        }
    });
});

/* A process's memory as Windows' reader gives it: regions of bytes at addresses, read through
 * calls, with no file a worker could open. */
function fakeProcess(regions: Array<{ start: bigint; bytes: Uint8Array }>) {
    const live = [...regions];
    const reads: Array<[bigint, number]> = [];
    const mem: ProcessMemory & { free(start: bigint): void; unreadable: Set<bigint> } = {
        unreadable: new Set(),
        regions: (): MemoryRegion[] =>
            live.map(r => ({ start: r.start, end: r.start + BigInt(r.bytes.length) })),
        read: (address, byteLength) => {
            reads.push([address, byteLength]);
            const r = live.find(
                x =>
                    address >= x.start &&
                    address + BigInt(byteLength) <= x.start + BigInt(x.bytes.length),
            );
            if (!r || mem.unreadable.has(r.start)) return null;
            const at = Number(address - r.start);
            return r.bytes.slice(at, at + byteLength);
        },
        free: start => {
            const i = live.findIndex(r => r.start === start);
            live.splice(i, 1);
        },
    };
    return { mem, reads };
}

const NEEDLE = Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff);
const SLICE = 4 * 1024 * 1024;

describe('a search through the process reader (WINMEM-04)', () => {
    it('finds every word-aligned place, across slice edges, each once, without a memory file', async () => {
        const bytes = new Uint8Array(SLICE * 2 + 4096);
        /* inside a slice, straddling the first slice's edge, inside the second, one
         * misaligned (not RAM), and one starting right on the third slice's first byte */
        const at = [100, SLICE - 32, SLICE + 128, SLICE + 1001, 2 * SLICE];
        for (const a of at) bytes.set(NEEDLE, a);
        const { mem, reads } = fakeProcess([{ start: 0x10000n, bytes }]);
        const searches = new MemorySearches();
        const job = () => memoryJob(mem, mem.regions(), NEEDLE);
        expect(searches.hits('k', job)).toBe('pending');
        await vi.waitFor(() => expect(searches.hits('k', job)).not.toBe('pending'), SEARCH_WAIT);
        const hits = searches.hits('k', job);
        expect(hits === 'pending' ? hits : hits.map(h => h.at)).toEqual(
            [100, SLICE - 32, SLICE + 128, 2 * SLICE].map(a => 0x10000n + BigInt(a)),
        );
        const whole = { start: 0x10000n, end: 0x10000n + BigInt(bytes.length) };
        expect(hits === 'pending' ? hits : hits.map(h => h.region)).toEqual([
            whole,
            whole,
            whole,
            whole,
        ]);
        /* read a slice at a time, never the whole region in one go */
        expect(Math.max(...reads.map(([, n]) => n))).toBeLessThan(SLICE + NEEDLE.length);
    });

    it('gives up on a needle found in more places than a game could be', async () => {
        const bytes = new Uint8Array((MAX_SEARCH_HITS + 1) * 64);
        for (let i = 0; i <= MAX_SEARCH_HITS; i++) bytes.set(NEEDLE, i * 64);
        const { mem } = fakeProcess([{ start: 0n, bytes }]);
        const searches = new MemorySearches();
        const job = () => memoryJob(mem, mem.regions(), NEEDLE);
        searches.hits('many', job);
        await vi.waitFor(
            () =>
                expect(() => searches.hits('many', job)).toThrow(
                    `the game's code was found in more than ${MAX_SEARCH_HITS} places`,
                ),
            SEARCH_WAIT,
        );
    });

    it('skips a region freed while it searched, and still finds the game in the next', async () => {
        const freed = new Uint8Array(SLICE * 2);
        const next = new Uint8Array(4096);
        next.set(NEEDLE, 64);
        const { mem } = fakeProcess([
            { start: 0x100000n, bytes: freed },
            { start: 0x10000000n, bytes: next },
        ]);
        const read = mem.read.bind(mem);
        let first = true;
        /* the emulator frees the first region after its first slice was read */
        mem.read = (a, n) => {
            const got = read(a, n);
            if (first) {
                first = false;
                mem.free(0x100000n);
            }
            return got;
        };
        const searches = new MemorySearches();
        const job = () => memoryJob(mem, mem.regions(), NEEDLE);
        searches.hits('k', job);
        await vi.waitFor(() => expect(searches.hits('k', job)).not.toBe('pending'), SEARCH_WAIT);
        const hits = searches.hits('k', job);
        expect(hits === 'pending' ? hits : hits.map(h => h.at)).toEqual([0x10000040n]);
    });

    it("fails on a region still there that can't be read: skipping it could make a copy look unique", async () => {
        const { mem } = fakeProcess([{ start: 0x100000n, bytes: new Uint8Array(4096) }]);
        mem.unreadable.add(0x100000n);
        const searches = new MemorySearches();
        const job = () => memoryJob(mem, mem.regions(), NEEDLE);
        searches.hits('k', job);
        await vi.waitFor(
            () =>
                expect(() => searches.hits('k', job)).toThrow(
                    "could not read the emulator's memory at 0x100000",
                ),
            SEARCH_WAIT,
        );
    });
});
