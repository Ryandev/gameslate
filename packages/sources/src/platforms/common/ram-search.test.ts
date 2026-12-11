import { describe, expect, it, vi } from 'vitest';
import { MemorySearches, searchJob } from './ram-search.js';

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
});
