import createDebug from 'debug';
import type { BootCodeHit, MemoryRegion, ProcessMemory, RamAnchor } from './console-memory.js';
import type { LiveCopyPicker } from './live-copy.js';
import { mapsPathOf, memoryJob, searchJob, type MemorySearches } from './ram-search.js';

/*
 * Finding a console's RAM in a running emulator across polls: each anchor's search runs in the
 * background (MemorySearches), the console judges its hits, and a shadow copy beside the live one
 * is told apart by which one changes (LiveCopyPicker).
 */

const log = createDebug('mabel:sources:ram-search');

/* enough hits to see mirrors and copies in a field report, without hundreds of lines */
const LOGGED_HITS = 8;

const hex = (n: bigint) => `0x${n.toString(16)}`;

function describeHits(hits: readonly BootCodeHit[]): string {
    const shown = hits.slice(0, LOGGED_HITS).map(({ at, region }) => {
        const backing = region.shared
            ? ` ${region.shared.id}@${hex(region.shared.fileOffset)}`
            : '';
        return `${hex(region.start)}+${hex(at - region.start)}${backing}`;
    });
    const more = hits.length > LOGGED_HITS ? ` and ${hits.length - LOGGED_HITS} more` : '';
    return `${shown.join(', ')}${more}`;
}

/** The game's code wasn't found in the emulator's memory for RAM_NOT_FOUND_MS: the emulator
 * isn't running it, or the game overwrote it (its build then needs a ramAnchor). */
export class RamNotFoundError extends Error {}

/** How long the search may find nothing before it says so. */
export const RAM_NOT_FOUND_MS = 60_000;

/** Where a background search reads, and the state it keeps between polls. */
export interface RamSearch {
    /** the process's memory file (`/proc/<pid>/mem`), which a worker thread searches; or, for a
     * process with no such file (Windows), its name in search keys (`win32:<pid>`) */
    memPath: string;
    /** Search through `mem`'s own reads on this thread, a slice at a time, rather than a worker
     * reading `memPath`: there is no memory file to hand a worker (windows-memory.ts). */
    readThroughMemory?: boolean;
    searches?: MemorySearches;
    picker?: LiveCopyPicker;
}

/** What one console's search looks for, and how it judges what it finds. */
export interface RamLookup {
    /** the search key of anchor `i` (one per emulator process, game and anchor) */
    keyOf(anchorIndex: number): string;
    anchors: readonly RamAnchor[];
    /** the regions that can hold the console's RAM */
    regions(): MemoryRegion[];
    /** where live RAM may start, judged from the anchor's hits */
    liveBases(hits: readonly BootCodeHit[], anchor: RamAnchor): bigint[];
    /** how much of each candidate the picker compares: enough to see a running game change */
    sampleBytes: number;
    /** what is said (as a RamNotFoundError) once every search has found nothing for
     * RAM_NOT_FOUND_MS */
    notFound(emptyMs: number): string;
}

/**
 * Where the console's RAM starts, or null while a search is pending or the game hasn't booted
 * yet (its code isn't in RAM): callers retry. Anchors are tried in order, a later one only once
 * the earlier ones found no live RAM. Throws when RAM shows up in more than one place and no copy
 * is clearly the live one, and once nothing has been found for RAM_NOT_FOUND_MS.
 */
export function locateRam(
    mem: ProcessMemory,
    lookup: RamLookup,
    search: RamSearch & Required<Pick<RamSearch, 'searches' | 'picker'>>,
): bigint | null {
    const { memPath, searches, picker } = search;
    const jobFor = (needle: Uint8Array) =>
        search.readThroughMemory
            ? memoryJob(mem, lookup.regions(), needle)
            : /* RetroArch frees memory of its own while a game starts, so a region can go meanwhile */
              searchJob(memPath, lookup.regions(), needle, { mapsPath: mapsPathOf(memPath) });
    for (const [i, anchor] of lookup.anchors.entries()) {
        const key = lookup.keyOf(i);
        const hits = searches.hits(key, () => jobFor(anchor.needle));
        if (hits === 'pending') return null;
        const bases = lookup.liveBases(hits, anchor);
        if (hits.length > 0) {
            log(
                '%s: hits %s; live RAM candidates: %s',
                key,
                describeHits(hits),
                bases.map(hex).join(', ') || 'none',
            );
        }
        if (bases.length === 0) continue;
        /* a shadow copy beside the live one: tell them apart by which one changes */
        const base =
            bases.length === 1 ? bases[0] : picker.pick(key, mem, bases, lookup.sampleBytes);
        if (base === 'pending') return null;
        if (base === undefined) continue;
        log(
            '%s: RAM at %s (%s)',
            key,
            hex(base),
            bases.length === 1 ? 'the one live candidate' : 'the copy that changed',
        );
        for (const j of lookup.anchors.keys()) searches.forget(lookup.keyOf(j));
        return base;
    }
    /* every search finished and none found RAM: a game boots in seconds, so after this long its
     * code isn't coming, and the player is told rather than left with a blank screen (Mario
     * Tennis, 2026-12-05, drew over its boot code and was never found, silently) */
    const emptyMs = searches.emptyFor(lookup.keyOf(0));
    if (emptyMs >= RAM_NOT_FOUND_MS) throw new RamNotFoundError(lookup.notFound(emptyMs));
    return null;
}
