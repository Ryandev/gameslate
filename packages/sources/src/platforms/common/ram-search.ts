import { Worker } from 'node:worker_threads';
import createDebug from 'debug';
import { z } from 'zod';
import type { BootCodeHit, MemoryRegion } from './console-memory.js';
import { monotonicMs } from '../../clock.js';

/*
 * Searching an emulator's memory for the game's code without stalling the daemon: an emulator
 * maps gigabytes (Gopher64: ~1.6 GB of private memory), which takes seconds to read. A worker
 * thread reads `/proc/<pid>/mem` into one reused buffer and reports where the bytes are; the
 * caller judges the hits (each console's live-RAM check, through locateRam) and retries until the
 * search is done. What it holds is bounded: one chunk buffer and at most MAX_SEARCH_HITS hits.
 */

/* bigints cross the thread boundary as decimal strings */
interface SearchRegion {
    start: string;
    end: string;
    shared?: { id: string; fileOffset: string };
}

interface SearchJob {
    memPath: string;
    regions: SearchRegion[];
    needle: Uint8Array;
    maxHits: number;
}

/* A game's code is in RAM, its mirrors and a few copies (a cached image, a CD buffer). A needle
 * found more often than this doesn't identify the game, and its hits would fill the heap: a
 * 64-byte run of zeros matched through mednafen_psx_hw's gigabytes killed the launch wrapper with
 * a 4 GB heap (Vagrant Story, 2026-12-12). */
export const MAX_SEARCH_HITS = 256;

/* Runs in the worker (plain JS: an eval'd worker can't load the bundle's modules). Reports every
 * word-aligned address where the needle starts; an unreadable stretch fails the search, as
 * skipping it could make a second copy look unique. */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const CHUNK = 16 * 1024 * 1024;
const { memPath, regions, needle, maxHits } = workerData;
const pattern = Buffer.from(needle);
const buf = Buffer.allocUnsafe(CHUNK + pattern.length);
const fd = fs.openSync(memPath, 'r');
const hits = [];
try {
    for (const r of regions) {
        const start = Number(r.start);
        const end = Number(r.end);
        for (let at = start; at < end; at += CHUNK) {
            const want = Math.min(CHUNK + pattern.length, end - at);
            const got = fs.readSync(fd, buf, 0, want, at);
            if (got !== want) throw new Error('could not read the emulator memory at 0x' + at.toString(16));
            const view = buf.subarray(0, got);
            for (let i = view.indexOf(pattern); i >= 0 && i < CHUNK; i = view.indexOf(pattern, i + 1)) {
                if ((at + i) % 4 === 0) {
                    if (hits.length === maxHits) {
                        throw new Error("the game's code was found in more than " + maxHits + " places in the emulator's memory, so it can't say where RAM is");
                    }
                    hits.push({
                        at: String(at + i),
                        start: r.start,
                        end: r.end,
                        ...(r.shared ? { shared: r.shared } : {}),
                    });
                }
            }
        }
    }
    parentPort.postMessage({ hits });
} finally {
    fs.closeSync(fd);
}
`;

const log = createDebug('gameslate:ram-search');

const Decimal = z.string().regex(/^\d+$/).transform(BigInt);

/* The worker's reply, checked: it crosses a thread boundary as untyped data. */
const ReplySchema = z.object({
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
const RETRY_MS = 5000;

/** Background searches by key (one per emulator process and game). */
export class MemorySearches {
    private readonly searches = new Map<string, Search>();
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
            if (known.state === 'failed') throw new Error(known.error);
            return known.hits;
        }
        this.start(key, job());
        return 'pending';
    }

    /** Forgets a key's search (its process exited, or its result was used). */
    forget(key: string): void {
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
        const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: job });
        worker.unref();
        const finish = (search: Search) => {
            const took = this.now() - startedAt;
            if (search.state === 'done') log('%s: %d hits in %d ms', key, search.hits.length, took);
            if (search.state === 'failed') log('%s: failed in %d ms: %s', key, took, search.error);
            this.searches.set(key, search);
        };
        const fail = (error: string) => finish({ state: 'failed', error, finishedAt: this.now() });
        worker.once('message', (raw: unknown) => {
            const reply = ReplySchema.safeParse(raw);
            if (!reply.success) {
                fail('the memory search sent a malformed reply');
                return;
            }
            finish({
                state: 'done',
                finishedAt: this.now(),
                hits: reply.data.hits.map(({ at, start, end, shared }) => ({
                    at,
                    region: { start, end, ...(shared ? { shared } : {}) },
                })),
            });
        });
        worker.once('error', e => fail(e.message));
        worker.once('exit', () => {
            if (this.searches.get(key)?.state === 'running')
                fail('the memory search stopped early');
        });
    }
}

/** A search job over a process's memory file (`/proc/<pid>/mem`, or any file laid out by address). */
export function searchJob(
    memPath: string,
    regions: readonly MemoryRegion[],
    needle: Uint8Array,
): SearchJob {
    return {
        maxHits: MAX_SEARCH_HITS,
        memPath,
        regions: regions.map(r => ({
            start: r.start.toString(),
            end: r.end.toString(),
            ...(r.shared
                ? { shared: { id: r.shared.id, fileOffset: r.shared.fileOffset.toString() } }
                : {}),
        })),
        needle,
    };
}
