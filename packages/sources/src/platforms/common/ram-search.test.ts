import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { MAX_SEARCH_HITS, MemorySearches, searchJob } from './ram-search.js';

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
