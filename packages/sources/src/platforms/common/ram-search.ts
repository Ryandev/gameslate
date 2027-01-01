import { setImmediate as nextTurn } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import createDebug from 'debug';
import { z } from 'zod';
import { codeHits } from './code-search.js';
import type { BootCodeHit, MemoryRegion, ProcessMemory } from './console-memory.js';
import { monotonicMs } from '../../clock.js';
import { guard } from '@mabelguide/sdk';

/*
 * Searching an emulator's memory for the game's code without stalling the daemon: an emulator
 * maps gigabytes (Gopher64: ~1.6 GB of private memory), which takes seconds to read. A worker
 * thread reads `/proc/<pid>/mem` into one reused buffer and reports where the bytes are; the
 * caller judges the hits (each console's live-RAM check, through locateRam) and retries until the
 * search is done. What it holds is bounded: one chunk buffer and at most MAX_SEARCH_HITS hits.
 * Windows has no memory file a worker could open, so there the search reads through the
 * process's own reader on this thread, a slice at a time between the daemon's other work
 * (memoryJob).
 */

/* bigints cross the thread boundary as decimal strings */
interface SearchRegion {
    start: string;
    end: string;
    shared?: { id: string; fileOffset: string };
    privateAnonymous?: boolean;
}

interface FileJob {
    kind: 'file';
    memPath: string;
    regions: SearchRegion[];
    needle: Uint8Array;
    maxHits: number;
    /** page addresses (decimal) the worker treats as refused by the kernel: for tests, as a
     * plain file has no page it won't read */
    unreadablePages?: string[];
    /** the process's list of mappings (`/proc/<pid>/maps`), when a region with nothing left in it by
     * the time it's read is to be left out of the search rather than fail it (WINMEM-17) */
    mapsPath?: string;
}

/** A search through a process's own reads (`ProcessMemory`), for one with no memory file. */
interface MemoryJob {
    kind: 'memory';
    mem: ProcessMemory;
    regions: MemoryRegion[];
    needle: Uint8Array;
    maxHits: number;
}

export type SearchJob = FileJob | MemoryJob;

/* How much a memory job reads between turns of the event loop: a few milliseconds' work (a
 * 2 MB read took 0.2 ms on Windows, the search of it about as long) */
const MEMORY_SLICE_BYTES = 4 * 1024 * 1024;

/* A game's code is in RAM, its mirrors and a few copies (a cached image, a CD buffer). A needle
 * found more often than this doesn't identify the game, and its hits would fill the heap: a
 * 64-byte run of zeros matched through mednafen_psx_hw's gigabytes killed the launch wrapper with
 * a 4 GB heap (Vagrant Story, 2026-12-12). */
export const MAX_SEARCH_HITS = 256;

/* How a search says a region could not be read (the worker's, and a memory job's through
 * codeHits): the one failure a game's first seconds cause and a retry cures (WINMEM-18). */
const CANNOT_READ_PREFIX = 'could not read the emulator memory at 0x';
const CANNOT_READ = /^could not read the emulator(?:'s)? memory at 0x[0-9a-f]+$/;

/* Runs in the worker (plain JS: an eval'd worker can't load the bundle's modules). Reports every
 * word-aligned address where the needle starts. One unreadable page of a private anonymous region
 * is skipped (unreadableOffsets); any larger unreadable stretch fails the search, as skipping it
 * could make a second copy look unique. */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const CHUNK = 16 * 1024 * 1024;
const PAGE = 4096;
const { memPath, regions, needle, maxHits, unreadablePages, mapsPath } = workerData;
const pattern = Buffer.from(needle);
const buf = Buffer.allocUnsafe(CHUNK + pattern.length);
const fd = fs.openSync(memPath, 'r');
const hits = [];
const simulated = new Set((unreadablePages || []).map(Number));
const skipped = new Set();
const cannotRead = at => new Error(${JSON.stringify(CANNOT_READ_PREFIX)} + at.toString(16));
/* the kernel's refusal of a page (EIO), or a short read; any other error is not "unreadable" */
function readPage(at, off, len) {
    if (simulated.has(at)) return false;
    try {
        return fs.readSync(fd, buf, off, len, at) === len;
    } catch (e) {
        if (e && e.code === 'EIO') return false;
        throw e;
    }
}
/* what a piece failed to give, a page at a time: the offsets of the pages that can't be read.
 * Only a single page of a private anonymous region is let go; two in a row, or any in another
 * kind of mapping, fail, as a skipped stretch could hide a second copy of the RAM. */
function unreadableOffsets(r, at, want) {
    const bad = [];
    for (let off = 0; off < want; off += PAGE) {
        if (readPage(at + off, off, Math.min(PAGE, want - off))) continue;
        const page = at + off;
        if (!r.privateAnonymous || skipped.has(page - PAGE)) throw cannotRead(page);
        skipped.add(page);
        bad.push(off);
    }
    return bad;
}
/* whether nothing readable is left where a region was: freed while the search ran, so it can't hold
 * the game's RAM (WINMEM-17, the memory job's regionGone). One that only shrank or split is still
 * there: what is left of it could hold a second copy, so it isn't skipped. */
function regionGone(r) {
    if (mapsPath === undefined) return false;
    let maps;
    try {
        maps = fs.readFileSync(mapsPath, 'utf8');
    } catch (e) {
        /* Recovered: no list to ask (the process is gone): nothing says the region was freed, so the search keeps its own failure */
        return false;
    }
    return !maps.split('\\n').some(line => {
        const m = /^([0-9a-f]+)-([0-9a-f]+) r/.exec(line);
        return m && BigInt('0x' + m[1]) < BigInt(r.end) && BigInt('0x' + m[2]) > BigInt(r.start);
    });
}
function scan(r, at, from, to) {
    const view = buf.subarray(from, to);
    for (let i = view.indexOf(pattern); i >= 0 && from + i < CHUNK; i = view.indexOf(pattern, i + 1)) {
        if ((at + from + i) % 4 === 0) {
            if (hits.length === maxHits) {
                throw new Error("the game's code was found in more than " + maxHits + " places in the emulator's memory, so it can't say where RAM is");
            }
            hits.push({
                at: String(at + from + i),
                start: r.start,
                end: r.end,
                ...(r.shared ? { shared: r.shared } : {}),
            });
        }
    }
}
try {
    for (const r of regions) {
        const start = Number(r.start);
        const end = Number(r.end);
        for (let at = start; at < end; at += CHUNK) {
            const want = Math.min(CHUNK + pattern.length, end - at);
            let got = -1;
            if (![...simulated].some(p => p >= at && p < at + want)) {
                try {
                    got = fs.readSync(fd, buf, 0, want, at);
                } catch (e) {
                    if (!e || e.code !== 'EIO') throw e;
                }
            }
            if (got === want) {
                scan(r, at, 0, want);
                continue;
            }
            let from = 0;
            let bad;
            try {
                bad = unreadableOffsets(r, at, want);
            } catch (e) {
                if (regionGone(r)) break;
                throw e;
            }
            for (const off of bad) {
                scan(r, at, from, off);
                from = off + PAGE;
            }
            scan(r, at, from, want);
        }
    }
    parentPort.postMessage({ hits, skipped: skipped.size });
} finally {
    fs.closeSync(fd);
}
`;

const log = createDebug('mabel:sources:ram-search');

const Decimal = z.string().regex(/^\d+$/).transform(BigInt);

/* The worker's reply, checked: it crosses a thread boundary as untyped data. */
const ReplySchema = z.object({
    skipped: z.number().int().nonnegative(),
    hits: z.array(
        z.object({
            at: Decimal,
            start: Decimal,
            end: Decimal,
            shared: z
                .object({ id: z.string().min(1), fileOffset: Decimal })
                .strict()
                .optional(),
        }),
    ),
});

type Search =
    | { state: 'running' }
    | { state: 'done'; hits: BootCodeHit[]; finishedAt: number }
    | { state: 'failed'; error: string; finishedAt: number };

/* A search that found nothing (the game hadn't booted) is reused this long before searching again. */
export const RETRY_MS = 5000;

/* Failed searches in a row, of a region that could not be read, before one is said to the player
 * (WINMEM-18): each is retried after RETRY_MS, so a game's first seconds (a region freed as it
 * starts) pass unseen, and one that keeps failing shows after about two retries. */
export const FAILED_SEARCHES_SAID = 3;

const CANNOT_READ_SAID = "the emulator's memory couldn't be read";

/** The list of mappings beside a process's memory file (`/proc/<pid>/mem`), or none for a memory
 * that isn't one: a region it no longer lists was freed while the search ran (WINMEM-17). */
export function mapsPathOf(memPath: string): string | undefined {
    return memPath.endsWith('/mem') ? `${memPath.slice(0, -'mem'.length)}maps` : undefined;
}

/** Background searches by key (one per emulator process and game). */
export class MemorySearches {
    private readonly searches = new Map<string, Search>();
    /* failed searches in a row, per key, of the kind that is retried quietly (WINMEM-18) */
    private readonly unreadableRuns = new Map<string, number>();
    /* when each key's searches were first found empty; cleared once its RAM is found */
    private readonly emptySince = new Map<string, number>();

    constructor(private readonly now: () => number = monotonicMs) {}

    /**
     * The hits of the search for `key`, or 'pending' while it runs (one is started if none is
     * fresh). Throws the search's error once it has failed.
     */
    hits(key: string, job: () => SearchJob): BootCodeHit[] | 'pending' {
        this.sweep();
        const known = this.searches.get(key);
        if (known?.state === 'running') return 'pending';
        if (known && this.now() - known.finishedAt < RETRY_MS) {
            if (known.state === 'failed') return this.failureOf(key, known.error);
            return known.hits;
        }
        this.start(key, job());
        return 'pending';
    }

    /* A failed search is retried: the first ones of an unreadable region are 'pending' (nothing to
     * say yet), the last is thrown without its address, which the log holds (WINMEM-18, 19). Any
     * other failure is thrown as it is. */
    private failureOf(key: string, error: string): 'pending' {
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the search's own error, said as it is */
        if (!CANNOT_READ.test(error)) throw new Error(error);
        if ((this.unreadableRuns.get(key) ?? 0) < FAILED_SEARCHES_SAID) return 'pending';
        throw new Error(CANNOT_READ_SAID, { cause: new Error(error) });
    }

    /** Forgets a key's search (its process exited, or its result was used). */
    forget(key: string): void {
        this.unreadableRuns.delete(key);
        if (this.searches.get(key)?.state !== 'running') this.searches.delete(key);
        this.emptySince.delete(key);
    }

    /** How long `key`'s finished searches have found nothing: 0 the first time it's asked. */
    emptyFor(key: string): number {
        const since = this.emptySince.get(key) ?? this.now();
        this.emptySince.set(key, since);
        return this.now() - since;
    }

    /* An expired result is as good as none: dropping them keeps searches for emulators that
     * exited without attaching (a game left in its menu) from piling up. */
    private sweep(): void {
        for (const [key, search] of this.searches) {
            if (search.state !== 'running' && this.now() - search.finishedAt >= RETRY_MS)
                this.searches.delete(key);
        }
    }

    /** How many searches are remembered (running or recent). */
    get size(): number {
        return this.searches.size;
    }

    private start(key: string, job: SearchJob): void {
        this.searches.set(key, { state: 'running' });
        const startedAt = this.now();
        const bytes = job.regions.reduce((n, r) => n + BigInt(r.end) - BigInt(r.start), 0n);
        log('%s: searching %d regions (%d MiB)', key, job.regions.length, Number(bytes >> 20n));
        const finish = (search: Search) => {
            const took = this.now() - startedAt;
            if (search.state === 'done') log('%s: %d hits in %d ms', key, search.hits.length, took);
            if (search.state === 'failed') log('%s: failed in %d ms: %s', key, took, search.error);
            if (search.state === 'done') this.unreadableRuns.delete(key);
            else if (search.state === 'failed' && CANNOT_READ.test(search.error))
                this.unreadableRuns.set(key, (this.unreadableRuns.get(key) ?? 0) + 1);
            this.searches.set(key, search);
        };
        const fail = (error: string) => finish({ state: 'failed', error, finishedAt: this.now() });
        if (job.kind === 'memory') {
            searchMemory(job).then(
                hits => finish({ state: 'done', finishedAt: this.now(), hits }),
                (e: unknown) => fail(e instanceof Error ? e.message : String(e)),
            );
            return;
        }
        this.startWorker(key, job, finish, fail);
    }

    private startWorker(
        key: string,
        job: FileJob,
        finish: (search: Search) => void,
        fail: (error: string) => void,
    ): void {
        const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: job });
        worker.unref();
        /* a worker answers once, and its end comes after its answer, when the key may already hold the next
         * search: only the first thing it says counts, and only for its own search */
        let answered = false;
        const first = (answer: () => void) => {
            if (answered) return;
            answered = true;
            answer();
        };
        const read = (raw: unknown) => {
            const reply = ReplySchema.safeParse(raw);
            if (!reply.success) {
                fail('the memory search sent a malformed reply');
                return;
            }
            if (reply.data.skipped > 0) {
                log(
                    '%s: skipped %d unreadable page(s) in private anonymous memory',
                    key,
                    reply.data.skipped,
                );
            }
            finish({
                state: 'done',
                finishedAt: this.now(),
                hits: reply.data.hits.map(({ at, start, end, shared }) => ({
                    at,
                    region: { start, end, ...(shared ? { shared } : {}) },
                })),
            });
        };
        worker.once('message', (raw: unknown) => first(() => read(raw)));
        worker.once('error', e => first(() => fail(e.message)));
        worker.once('exit', () => first(() => fail('the memory search stopped early')));
    }
}

/** A search job over a process's memory file (`/proc/<pid>/mem`, or any file laid out by address). */
export function searchJob(
    memPath: string,
    regions: readonly MemoryRegion[],
    needle: Uint8Array,
    options: { unreadablePages?: bigint[]; mapsPath?: string } = {},
): FileJob {
    return {
        kind: 'file',
        maxHits: MAX_SEARCH_HITS,
        memPath,
        regions: regions.map(r => ({
            start: r.start.toString(),
            end: r.end.toString(),
            ...(r.shared
                ? { shared: { id: r.shared.id, fileOffset: r.shared.fileOffset.toString() } }
                : {}),
            ...(r.privateAnonymous ? { privateAnonymous: true } : {}),
        })),
        needle,
        ...(options.unreadablePages
            ? { unreadablePages: options.unreadablePages.map(String) }
            : {}),
        ...(options.mapsPath === undefined ? {} : { mapsPath: options.mapsPath }),
    };
}

/** A search job read through `mem` itself, on this thread a slice at a time: for a process with
 * no memory file a worker could open (a Windows process, windows-memory.ts). */
export function memoryJob(
    mem: ProcessMemory,
    regions: readonly MemoryRegion[],
    needle: Uint8Array,
): MemoryJob {
    return { kind: 'memory', mem, regions: [...regions], needle, maxHits: MAX_SEARCH_HITS };
}

/* Whether nothing readable is left where `region` was: freed, or its pages made unreadable, while
 * the search ran. It can't hold the game's RAM then, so its unread rest is skipped (WINMEM-17). A
 * region still there, whole or in part, that can't be read fails the search, as the worker's does. */
function regionGone(mem: ProcessMemory, region: MemoryRegion): boolean {
    mem.refreshMappings?.();
    return !mem.regions().some(r => r.start < region.end && r.end > region.start);
}

/* The worker's search, read through `mem` in slices: the same hits, word-aligned and bounded. */
async function searchMemory(job: MemoryJob): Promise<BootCodeHit[]> {
    const { mem, needle } = job;
    const hits: BootCodeHit[] = [];
    for (const region of job.regions) {
        for (let at = region.start; at < region.end; at += BigInt(MEMORY_SLICE_BYTES)) {
            /* a slice reaches one byte short of a needle past its end: a match starting in the
             * next slice is that slice's */
            const reach = at + BigInt(MEMORY_SLICE_BYTES + needle.length - 1);
            const slice = { start: at, end: reach < region.end ? reach : region.end };
            let found: BootCodeHit[];
            try {
                found = codeHits(mem, slice, needle);
            } catch (e) {
                if (regionGone(mem, region)) break;
                throw e;
            }
            for (const hit of found) {
                guard(
                    hits.length !== job.maxHits,
                    `the game's code was found in more than ${job.maxHits} places in the emulator's memory, so it can't say where RAM is`,
                );
                hits.push({ at: hit.at, region });
            }
            await nextTurn();
        }
    }
    return hits;
}
