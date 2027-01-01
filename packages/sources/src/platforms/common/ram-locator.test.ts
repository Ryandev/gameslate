import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProcessMemory } from './console-memory.js';
import { LiveCopyPicker } from './live-copy.js';
import { locateRam, type RamLookup } from './ram-locator.js';
import { MemorySearches } from './ram-search.js';

const PAGE = 4096;
const NEEDLE = Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff);
const SEARCH_WAIT = { timeout: 5000 };

const folders: string[] = [];
afterEach(() => {
    for (const f of folders.splice(0)) fs.rmSync(f, { recursive: true });
});

/* A process's folder as /proc has it: `mem` holds the needle in its first page, and `maps` lists
 * only that page: the region after it was freed while the search ran (the emulator frees memory of
 * its own as a game starts). */
function procFolder(): string {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-locator-'));
    folders.push(folder);
    const bytes = new Uint8Array(PAGE);
    bytes.set(NEEDLE, 8);
    fs.writeFileSync(path.join(folder, 'mem'), bytes);
    fs.writeFileSync(path.join(folder, 'maps'), `0-${PAGE.toString(16)} rw-p 0 00:00 0\n`);
    return folder;
}

const lookup: RamLookup = {
    keyOf: () => 'k',
    anchors: [{ needle: NEEDLE, ramOffset: 0, romOffset: 0 }],
    regions: () => [
        { start: 0n, end: BigInt(PAGE) },
        { start: BigInt(PAGE), end: BigInt(PAGE * 2) },
    ],
    liveBases: hits => hits.map(h => h.at),
    sampleBytes: 16,
    notFound: () => 'not found',
};

const unusedMemory: ProcessMemory = { regions: () => [], read: () => null };

describe("a region freed while the console's RAM is searched for, on Linux (WINMEM-17, #1146)", () => {
    it("WINMEM-17: is left out for any console, by the process's list of mappings beside its memory file", async () => {
        const folder = procFolder();
        const searches = new MemorySearches();
        const search = {
            memPath: path.join(folder, 'mem'),
            searches,
            picker: new LiveCopyPicker(),
        };
        let base: bigint | null = null;
        await vi.waitFor(() => {
            base = locateRam(unusedMemory, lookup, search);
            expect(base).not.toBeNull();
        }, SEARCH_WAIT);
        expect(base).toBe(8n);
    });
});
