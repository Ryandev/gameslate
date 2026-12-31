import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { guard } from '@mabelguide/sdk';
import createDebug from 'debug';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BootCodeHit, MemoryRegion, ProcessMemory } from './console-memory.js';
import {
    FAILED_SEARCHES_SAID,
    MAX_SEARCH_HITS,
    memoryJob,
    MemorySearches,
    RETRY_MS,
    searchJob,
} from './ram-search.js';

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

const PAGE = 4096;

/* Four pages: the needle at 8 in the first and third, nothing in the second and fourth. What the
 * kernel refuses is simulated (`unreadablePages`): a plain file has no page it won't read. */
function pagedFile(contents?: Uint8Array): { memPath: string; cleanup: () => void } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-search-'));
    const memPath = path.join(dir, 'mem');
    const bytes = contents ?? new Uint8Array(PAGE * 4);
    if (!contents) {
        bytes.set(NEEDLE, 8);
        bytes.set(NEEDLE, PAGE * 2 + 8);
    }
    fs.writeFileSync(memPath, bytes);
    return { memPath, cleanup: () => fs.rmSync(dir, { recursive: true }) };
}

/* what the debug lines said, from the start of a test (the address of a failed search goes there,
 * WINMEM-19) */
const debugLines: string[] = [];
const savedLog = createDebug.log;
beforeEach(() => {
    debugLines.length = 0;
    createDebug.enable('mabel:sources:ram-search');
    createDebug.log = (...args: unknown[]) => debugLines.push(args.join(' '));
});
afterEach(() => {
    createDebug.log = savedLog;
    createDebug.disable();
});
const failedSearches = () => debugLines.filter(l => l.includes(': failed in ')).length;

/* A clock for MemorySearches that only the test moves: a failed search is asked for again after
 * RETRY_MS, which here passes the moment a failure shows in the debug lines. */
function retryClock() {
    let now = 0;
    return { now: () => now, passRetryTime: () => (now += RETRY_MS) };
}

/* What a caller that asks again at every poll ends up with: the hits, or the error said. */
async function untilSettled(
    searches: MemorySearches,
    key: string,
    job: () => ReturnType<typeof searchJob> | ReturnType<typeof memoryJob>,
    clock: ReturnType<typeof retryClock>,
): Promise<BootCodeHit[] | Error> {
    let outcome: BootCodeHit[] | Error | undefined;
    let seen = 0;
    await vi.waitFor(() => {
        try {
            const hits = searches.hits(key, job);
            if (hits !== 'pending') outcome = hits;
        } catch (e) {
            outcome = e instanceof Error ? e : new Error(String(e));
        }
        if (outcome === undefined && failedSearches() > seen) {
            seen = failedSearches();
            clock.passRetryTime();
        }
        expect(outcome).toBeDefined();
    }, SEARCH_WAIT);
    return outcome ?? new Error('no outcome');
}

/* an error as said, with the cause it keeps for the log: tests that name an address read both */
const said = (out: bigint[] | Error): string =>
    out instanceof Error
        ? `${out.message} | ${out.cause instanceof Error ? out.cause.message : ''}`
        : String(out);

async function runSearch(
    memPath: string,
    regions: MemoryRegion[],
    unreadablePages: bigint[],
    mapsPath?: string,
): Promise<bigint[] | Error> {
    const clock = retryClock();
    const searches = new MemorySearches(clock.now);
    const job = () => searchJob(memPath, regions, NEEDLE, { unreadablePages, mapsPath });
    searches.hits('k', job);
    const out = await untilSettled(searches, 'k', job, clock);
    return out instanceof Error ? out : out.map(h => h.at);
}

async function runFileSearch(
    region: MemoryRegion | MemoryRegion[],
    unreadablePages: bigint[],
    contents?: Uint8Array,
): Promise<bigint[] | Error> {
    const { memPath, cleanup } = pagedFile(contents);
    try {
        return await runSearch(memPath, [region].flat(), unreadablePages);
    } finally {
        cleanup();
    }
}

const WHOLE = { start: 0n, end: BigInt(PAGE * 4) };

describe('a region freed while the search runs', () => {
    /* the needle in the first page, and in the third, past the region that is gone */
    const regions = [
        { start: 0n, end: BigInt(PAGE) },
        { start: BigInt(PAGE), end: BigInt(PAGE * 2) },
        { start: BigInt(PAGE * 2), end: BigInt(PAGE * 4) },
    ];
    const mapped = (...lines: string[]) => [...lines, ''].join('\n');
    const search = async (maps: string | undefined) => {
        const { memPath, cleanup } = pagedFile();
        const mapsPath = `${memPath}.maps`;
        if (maps !== undefined) fs.writeFileSync(mapsPath, maps);
        try {
            return await runSearch(memPath, regions, [BigInt(PAGE)], maps && mapsPath);
        } finally {
            cleanup();
        }
    };

    it.each([
        ['unmapped', mapped('0-1000 rw-p 0 00:00 0', '2000-4000 rw-p 0 00:00 0')],
        ['no longer readable', mapped('0-1000 rw-p 0 00:00 0', '1000-2000 ---p 0 00:00 0')],
    ])('WINMEM-17: is left out when asked for: %s', async (_, maps) => {
        expect(await search(maps)).toEqual([8n, BigInt(PAGE * 2 + 8)]);
    });

    it("WINMEM-17: a list of mappings that can't be read leaves the search failing as it was, not with the list's own error", async () => {
        const { memPath, cleanup } = pagedFile();
        try {
            const out = await runSearch(memPath, regions, [BigInt(PAGE)], `${memPath}.nothing`);
            expect(said(out)).toMatch(/could not read the emulator memory at 0x1000/);
            expect(said(out)).not.toMatch(/ENOENT/);
        } finally {
            cleanup();
        }
    });

    it.each([
        ['still mapped', mapped('0-4000 rw-p 0 00:00 0')],
        ['shorter than it was', mapped('0-1800 rw-p 0 00:00 0')],
        ['only its end left', mapped('0-1000 rw-p 0 00:00 0', '1800-4000 rw-p 0 00:00 0')],
        [
            'split in two',
            mapped('0-1400 rw-p 0 00:00 0', '1400-1800 ---p 0 00:00 0', '1800-4000 rw-p 0 00:00 0'),
        ],
        ['with no list of mappings to ask', undefined],
    ])('WINMEM-17: fails the search otherwise: %s', async (_, maps) => {
        expect(said(await search(maps))).toMatch(/could not read the emulator memory at 0x1000/);
    });
});

describe('a search over a page the kernel will not read (WINMEM-14 to 16, #849)', () => {
    it('WINMEM-14: skips one unreadable page of a private anonymous region and finds the RAM on both sides', async () => {
        const lines: string[] = [];
        const saved = createDebug.log;
        createDebug.enable('mabel:sources:ram-search');
        createDebug.log = (...args: unknown[]) => lines.push(args.join(' '));
        try {
            expect(
                await runFileSearch({ ...WHOLE, privateAnonymous: true }, [BigInt(PAGE)]),
            ).toEqual([8n, BigInt(PAGE * 2 + 8)]);
        } finally {
            createDebug.log = saved;
            createDebug.disable();
        }
        /* WINMEM-16: said once, with the count */
        expect(lines.filter(l => l.includes('skipped'))).toHaveLength(1);
        expect(lines.find(l => l.includes('skipped'))).toMatch(/skipped.* 1$/);
    });

    it('WINMEM-14: does not find a needle that crosses the skipped page', async () => {
        const bytes = new Uint8Array(PAGE * 4);
        bytes.set(NEEDLE.subarray(0, 32), PAGE - 32);
        bytes.set(NEEDLE.subarray(32), PAGE);
        expect(
            await runFileSearch({ ...WHOLE, privateAnonymous: true }, [BigInt(PAGE)], bytes),
        ).toEqual([]);
    });

    it('WINMEM-15: still fails on two unreadable pages in a row', async () => {
        const out = await runFileSearch({ ...WHOLE, privateAnonymous: true }, [
            BigInt(PAGE),
            BigInt(PAGE * 2),
        ]);
        expect(said(out)).toMatch(/could not read the emulator memory at 0x2000/);
    });

    it('WINMEM-15: still fails on one unreadable page in a shared region', async () => {
        const out = await runFileSearch({ ...WHOLE, shared: { id: '00:01:77', fileOffset: 0n } }, [
            BigInt(PAGE),
        ]);
        expect(said(out)).toMatch(/could not read the emulator memory at 0x1000/);
    });

    it('WINMEM-15: still fails on one unreadable page in a mapping that is not private anonymous', async () => {
        const out = await runFileSearch(WHOLE, [BigInt(PAGE)]);
        expect(said(out)).toMatch(/could not read the emulator memory at 0x1000/);
    });

    it('WINMEM-14: a needle wholly inside the skipped page is not found, though the file holds it', async () => {
        /* the second region's page 1 is skipped, and the buffer still holds the first region's
         * bytes there: a search that read on from the page's start would find them */
        const bytes = new Uint8Array(PAGE * 8);
        bytes.set(NEEDLE, PAGE + 8);
        bytes.set(NEEDLE, PAGE * 5 + 8);
        const out = await runFileSearch(
            [
                { start: 0n, end: BigInt(PAGE * 4), privateAnonymous: true },
                { start: BigInt(PAGE * 4), end: BigInt(PAGE * 8), privateAnonymous: true },
            ],
            [BigInt(PAGE * 5)],
            bytes,
        );
        expect(out).toEqual([BigInt(PAGE + 8)]);
    });

    it('WINMEM-14: a needle starting at the next 16 MB piece is reported once, by that piece', async () => {
        const chunk = 16 * 1024 * 1024;
        const bytes = new Uint8Array(chunk + PAGE);
        bytes.set(NEEDLE, chunk);
        const out = await runFileSearch(
            { start: 0n, end: BigInt(chunk + PAGE), privateAnonymous: true },
            [0n],
            bytes,
        );
        expect(out).toEqual([BigInt(chunk)]);
    });
});

/* The kernel's own refusal, on a real process: the page after its [heap] is unmapped, so
 * /proc/<pid>/mem answers it with EIO. Only Linux has the file. */
describe.skipIf(process.platform !== 'linux')('a search of a real process (WINMEM-14, 15)', () => {
    let pid = 0;
    beforeAll(() => {
        pid = spawn('sleep', ['60'], { stdio: 'ignore' }).pid ?? 0;
        guard(pid > 0, 'sleep did not start');
    });
    afterAll(() => {
        if (pid > 0) process.kill(pid);
    });

    async function heapEnd(): Promise<bigint> {
        const maps = (): string[] => {
            try {
                return fs.readFileSync(`/proc/${pid}/maps`, 'utf8').split('\n');
            } catch {
                return [];
            }
        };
        let line: string | undefined;
        await vi.waitFor(() => {
            line = maps().find(l => l.endsWith('[heap]'));
            expect(line).toBeDefined();
        }, SEARCH_WAIT);
        const range = /^[0-9a-f]+-([0-9a-f]+) /.exec(line ?? '');
        if (!range?.[1]) throw new Error(`no heap in ${line}`);
        return BigInt(`0x${range[1]}`);
    }

    const memPath = () => `/proc/${pid}/mem`;
    const region = (start: bigint, end: bigint): MemoryRegion => ({
        start,
        end,
        privateAnonymous: true,
    });

    it('WINMEM-14: skips the one page the kernel refuses, after readable ones', async () => {
        const end = await heapEnd();
        expect(await runSearch(memPath(), [region(end - 8192n, end + 4096n)], [])).toEqual([]);
    });

    it('WINMEM-14: skips it when the refusal is the first read of the 16 MB piece', async () => {
        const end = await heapEnd();
        expect(await runSearch(memPath(), [region(end, end + 4096n)], [])).toEqual([]);
    });

    it('WINMEM-15: fails on two refused pages in a row', async () => {
        const end = await heapEnd();
        const out = await runSearch(memPath(), [region(end - 8192n, end + 8192n)], []);
        expect(said(out)).toMatch(/could not read the emulator memory at 0x/);
    });

    it('WINMEM-15: fails on a refused page in a region that is not private anonymous', async () => {
        const end = await heapEnd();
        const out = await runSearch(memPath(), [{ start: end, end: end + 4096n }], []);
        expect(said(out)).toMatch(/could not read the emulator memory at 0x/);
    });

    it('WINMEM-15: fails on any other error', async () => {
        const out = await runSearch(os.tmpdir(), [region(0n, 4096n)], []);
        expect(String(out)).toMatch(/EISDIR/);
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

    it.each([
        ['its end freed', [[0n, SLICE]]],
        ['its start freed', [[BigInt(SLICE), SLICE]]],
        [
            'its middle freed',
            [
                [0n, 4096],
                [BigInt(SLICE * 2 - 4096), 4096],
            ],
        ],
    ] as Array<[string, Array<[bigint, number]>]>)(
        'WINMEM-17: fails on a region part of which is still there: %s',
        async (_, left) => {
            const start = 0x100000n;
            const { mem } = fakeProcess([{ start, bytes: new Uint8Array(SLICE * 2) }]);
            const whole = mem.regions();
            mem.regions = () =>
                left.map(([at, size]) => ({ start: start + at, end: start + at + BigInt(size) }));
            mem.read = () => null;
            const clock = retryClock();
            const searches = new MemorySearches(clock.now);
            const job = () => memoryJob(mem, whole, NEEDLE);
            searches.hits('k', job);
            const out = await untilSettled(searches, 'k', job, clock);
            expect(said(out instanceof Error ? out : [])).toMatch(
                "could not read the emulator's memory at 0x100000",
            );
        },
    );

    it("fails on a region still there that can't be read: skipping it could make a copy look unique", async () => {
        const { mem } = fakeProcess([{ start: 0x100000n, bytes: new Uint8Array(4096) }]);
        mem.unreadable.add(0x100000n);
        const clock = retryClock();
        const searches = new MemorySearches(clock.now);
        const job = () => memoryJob(mem, mem.regions(), NEEDLE);
        searches.hits('k', job);
        const out = await untilSettled(searches, 'k', job, clock);
        expect(said(out instanceof Error ? out : [])).toMatch(
            "could not read the emulator's memory at 0x100000",
        );
    });
});

describe('a search that fails to read a region and is tried again (WINMEM-18, 19, #1146)', () => {
    /* a shared region with a page the kernel refuses: the search fails, whatever its maps say */
    const failing = (unreadable: bigint[]) => () =>
        searchJob(pagedPath(), [{ ...WHOLE, shared: { id: '00:01:77', fileOffset: 0n } }], NEEDLE, {
            unreadablePages: unreadable,
        });
    let cleanups: Array<() => void> = [];
    let file: string | null = null;
    function pagedPath(): string {
        if (file === null) {
            const made = pagedFile();
            file = made.memPath;
            cleanups.push(made.cleanup);
        }
        return file;
    }
    afterEach(() => {
        for (const c of cleanups) c();
        cleanups = [];
        file = null;
    });

    /* waits for the n-th failed search to have finished */
    const afterFailure = (n: number) =>
        vi.waitFor(() => expect(failedSearches()).toBeGreaterThanOrEqual(n), SEARCH_WAIT);

    it('WINMEM-18: says nothing for the failures before the last, asking again after RETRY_MS', async () => {
        const clock = retryClock();
        const searches = new MemorySearches(clock.now);
        const job = failing([BigInt(PAGE)]);
        expect(searches.hits('k', job)).toBe('pending');
        for (let attempt = 1; attempt < FAILED_SEARCHES_SAID; attempt++) {
            await afterFailure(attempt);
            /* failed, and about to be tried again: pending, never an error, inside the window too */
            expect(searches.hits('k', job)).toBe('pending');
            clock.passRetryTime();
            expect(searches.hits('k', job)).toBe('pending');
        }
        await afterFailure(FAILED_SEARCHES_SAID);
        expect(() => searches.hits('k', job)).toThrow("the emulator's memory couldn't be read");
    });

    it('WINMEM-19: the failure that is said has no address in it; each failed search logged it', async () => {
        const clock = retryClock();
        const searches = new MemorySearches(clock.now);
        const out = await untilSettled(searches, 'k', failing([BigInt(PAGE)]), clock);
        expect(out).toBeInstanceOf(Error);
        expect(out instanceof Error ? out.message : '').not.toMatch(/0x|[0-9a-f]{4}/);
        expect(failedSearches()).toBe(FAILED_SEARCHES_SAID);
        expect(
            debugLines.filter(l => l.includes('failed in') && l.includes('0x1000')),
        ).toHaveLength(FAILED_SEARCHES_SAID);
    });

    it('WINMEM-18: a search that then finds the game says nothing, and starts the count again', async () => {
        const clock = retryClock();
        const searches = new MemorySearches(clock.now);
        let unreadable = [BigInt(PAGE)];
        const job = () => failing(unreadable)();
        searches.hits('k', job);
        await afterFailure(1);
        clock.passRetryTime();
        unreadable = [];
        expect(searches.hits('k', job)).toBe('pending');
        await vi.waitFor(() => expect(searches.hits('k', job)).not.toBe('pending'), SEARCH_WAIT);
        /* two more failures are still quiet: the one before the find no longer counts */
        unreadable = [BigInt(PAGE)];
        for (let n = 2; n <= FAILED_SEARCHES_SAID; n++) {
            clock.passRetryTime();
            searches.hits('k', job);
            await afterFailure(n);
            expect(searches.hits('k', job)).toBe('pending');
        }
    });

    it('WINMEM-18: a worker that ends late says nothing of the search started after its own', async () => {
        /* each worker's end is held until the test lets it be heard */
        const ends: Array<(code: number) => void> = [];
        const held = vi.spyOn(Worker.prototype, 'once').mockImplementation(function (
            this: Worker,
            event: string | symbol,
            heard: (...args: unknown[]) => void,
        ) {
            if (event === 'exit') ends.push(heard);
            else this.on(event, heard);
            return this;
        });
        try {
            const clock = retryClock();
            const searches = new MemorySearches(clock.now);
            const job = failing([BigInt(PAGE)]);
            searches.hits('k', job);
            await afterFailure(1);
            clock.passRetryTime();
            expect(searches.hits('k', job)).toBe('pending');
            expect(ends).toHaveLength(2);
            ends[0]?.(1);
            expect(failedSearches()).toBe(1);
            /* its own end, with no answer before it, is still a failure */
            ends[1]?.(1);
            expect(failedSearches()).toBe(2);
        } finally {
            held.mockRestore();
        }
    });

    it('WINMEM-18: a failure that is not an unreadable region is said at once', async () => {
        const searches = new MemorySearches();
        const job = () => searchJob('/nonexistent/mem', [WHOLE], NEEDLE);
        searches.hits('k', job);
        await vi.waitFor(
            () => expect(() => searches.hits('k', job)).toThrow(/ENOENT/),
            SEARCH_WAIT,
        );
    });
});
