import type { BootCodeHit, MemoryRegion, ProcessMemory } from './console-memory.js';

/*
 * Searching an emulator's memory for a game's code synchronously, and turning where it was found
 * into where the console's RAM starts. Each console judges a hit (is it live RAM, or a copy of the
 * image?); finding the hits and keeping one RAM mapped several times as one are shared.
 */

const SCAN_CHUNK_BYTES = 16 * 1024 * 1024;

/* Buffer's native search: scanning an emulator's gigabyte of memory byte by byte in JS took minutes. */
function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number): number {
    return Buffer.from(haystack.buffer, haystack.byteOffset, haystack.byteLength).indexOf(
        needle,
        from,
    );
}

/** Regions big enough to hold `bytes` of the console's RAM. */
export const regionsAtLeast = (mem: ProcessMemory, bytes: number): MemoryRegion[] =>
    mem.regions().filter(r => r.end - r.start >= BigInt(bytes));

/** Word-aligned spots in one region where the game's code sits. */
export function codeHits(
    mem: ProcessMemory,
    region: MemoryRegion,
    needle: Uint8Array,
): BootCodeHit[] {
    const hits: BootCodeHit[] = [];
    const { start, end } = region;
    for (let at = start; at < end; at += BigInt(SCAN_CHUNK_BYTES)) {
        /* chunks overlap by the needle, so a match across a chunk boundary is still found */
        const span = BigInt(SCAN_CHUNK_BYTES + needle.length);
        const chunk = mem.read(at, Number(end - at < span ? end - at : span));
        /* skipping an unreadable stretch could make a second copy look unique */
        if (!chunk) throw new Error(`could not read the emulator's memory at 0x${at.toString(16)}`);
        for (
            let i = indexOf(chunk, needle, 0);
            i >= 0 && i < SCAN_CHUNK_BYTES;
            i = indexOf(chunk, needle, i + 1)
        ) {
            /* console RAM is word-aligned; a misaligned match may overlap an aligned one */
            if ((at + BigInt(i)) % 4n === 0n) hits.push({ at: at + BigInt(i), region });
        }
    }
    return hits;
}

/** A place the console's RAM may start, and the region it was found in. */
export interface RamCandidate {
    base: bigint;
    region: MemoryRegion;
}

/**
 * The candidates' bases in order, each once. Aliases of one `rw-s` backing (the same `dev:inode`
 * and file offset, e.g. Beetle PSX and PCSX-ReARMed mapping the PlayStation's four 2 MB hardware
 * RAM mirrors from one `lightrec_memfd`) are one RAM: only the first is kept. Independent copies
 * stay distinct.
 */
export function distinctBases(candidates: readonly RamCandidate[]): bigint[] {
    const bases: bigint[] = [];
    const seenBases = new Set<bigint>();
    const seenShared = new Set<string>();
    for (const { base, region } of candidates) {
        if (seenBases.has(base)) continue;
        if (region.shared) {
            const backingOffset = region.shared.fileOffset + (base - region.start);
            const aliasKey = `${region.shared.id}:${backingOffset.toString(16)}`;
            if (seenShared.has(aliasKey)) continue;
            seenShared.add(aliasKey);
        }
        seenBases.add(base);
        bases.push(base);
    }
    return bases;
}

/** The one base among live candidates, null for none; throws when RAM shows up in more than one
 * place (a search may not guess which is the game's). */
export function oneBase(live: readonly bigint[]): bigint | null {
    if (live.length > 1) {
        throw new Error(`the game's RAM is in ${live.length} places in the emulator's memory`);
    }
    return live[0] ?? null;
}
