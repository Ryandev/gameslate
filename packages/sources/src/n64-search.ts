import { Worker } from 'node:worker_threads';
import type { BootCodeHit, MemoryRegion } from './n64.js';

/*
 * Searching an emulator's memory for the game's code without stalling the daemon: an emulator
 * maps gigabytes (Gopher64: ~1.6 GB of private memory), which takes seconds to read. A worker
 * thread reads `/proc/<pid>/mem` into one reused buffer and reports where the bytes are; the
 * caller judges the hits (rdramFromHits) and retries until the search is done.
 */

interface SearchRegion {
    start: string;
    end: string;
    sharedId?: string;
    fileOffset?: string;
}

interface SearchJob {
    memPath: string;
    regions: SearchRegion[];
    needle: Uint8Array;
}

/* Runs in the worker (plain JS: an eval'd worker can't load the bundle's modules). Reports every
 * word-aligned address where the needle starts; an unreadable stretch fails the search, as
 * skipping it could make a second copy look unique. */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const CHUNK = 16 * 1024 * 1024;
const { memPath, regions, needle } = workerData;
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
                    hits.push({
                        at: String(at + i),
                        start: r.start,
                        end: r.end,
                        ...(r.sharedId !== undefined ? { sharedId: r.sharedId, fileOffset: r.fileOffset ?? '0' } : {}),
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

interface ReplyHit {
    at: string;
    start: string;
    end: string;
    sharedId?: string;
    fileOffset?: string;
}

interface Reply {
    hits: ReplyHit[];
}

const isDecimal = (v: unknown): v is string => typeof v === 'string' && /^\d+$/.test(v);

function isReplyHit(h: unknown): h is ReplyHit {
    if (typeof h !== 'object' || h === null || !('at' in h) || !('start' in h) || !('end' in h)) {
        return false;
    }
    if (!isDecimal(h.at) || !isDecimal(h.start) || !isDecimal(h.end)) return false;
    if ('sharedId' in h && h.sharedId !== undefined && typeof h.sharedId !== 'string') return false;
    if ('fileOffset' in h && h.fileOffset !== undefined && !isDecimal(h.fileOffset)) return false;
    return true;
}

/* The worker's reply, checked: it crosses a thread boundary as untyped data. */
function isReply(v: unknown): v is Reply {
    return (
        typeof v === 'object' &&
        v !== null &&
        'hits' in v &&
        Array.isArray(v.hits) &&
        v.hits.every(isReplyHit)
    );
}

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

    constructor(private readonly now: () => number = Date.now) {}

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
        const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: job });
        worker.unref();
        const finish = (search: Search) => this.searches.set(key, search);
        const fail = (error: string) => finish({ state: 'failed', error, finishedAt: this.now() });
        worker.once('message', (raw: unknown) => {
            if (!isReply(raw)) return fail('the memory search sent a malformed reply');
            finish({
                state: 'done',
                finishedAt: this.now(),
                hits: raw.hits.map(h => ({
                    at: BigInt(h.at),
                    region: {
                        start: BigInt(h.start),
                        end: BigInt(h.end),
                        ...(h.sharedId !== undefined
                            ? { sharedId: h.sharedId, fileOffset: BigInt(h.fileOffset ?? '0') }
                            : {}),
                    },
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
        memPath,
        regions: regions.map(r => ({
            start: r.start.toString(),
            end: r.end.toString(),
            ...(r.sharedId !== undefined
                ? { sharedId: r.sharedId, fileOffset: (r.fileOffset ?? 0n).toString() }
                : {}),
        })),
        needle,
    };
}
