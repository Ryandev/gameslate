import createDebug from 'debug';
import { Bytes, guard } from '@gameslate/sdk';
import { oneBase, regionsAtLeast } from '../common/code-search.js';
import type { ConsoleMemory, ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS, RamNotFoundError, type RamSearch } from '../common/ram-locator.js';
import { memoryJob, MemorySearches, searchJob } from '../common/ram-search.js';
import { SNES_HEADER_ADDRESS, snesBuildId, type SnesRom } from './snes-rom.js';

/*
 * A Super Nintendo's 128 KB of work RAM inside Snes9x (RetroArch's core, or standalone).
 *
 * A cartridge runs from its ROM, so RAM holds no code of the game's to search for, and Snes9x keeps
 * RAM in an ordinary variable with no name. What says where it is is Snes9x's own table of the
 * console's address space: a pointer for each of the 4,096 blocks of 4 KB, such that pointer +
 * the 16-bit address is the byte. So:
 *   1. the cartridge's header, which the console sees at 00:FFC0, is found in the emulator;
 *   2. the blocks 00:8000 to 00:FFFF hold one pointer eight times over, the header's place - FFC0;
 *      those 64 bytes are searched for, and are the table's ninth to sixteenth entries;
 *   3. the table then names RAM itself: banks 7E and 7F, and 00:0000 to 00:1FFF, its first 8 KB.
 * All 34 of those entries must agree. The emulator reads the game's memory through this table, so
 * what it names is the RAM the game runs on, not a copy (a save state, rewind) that looks like it.
 */

const log = createDebug('gameslate:snes');

/** Work RAM's size. */
export const SNES_WRAM_BYTES = 128 * 1024;
/** Where the console has it: banks 7E and 7F. */
export const SNES_WRAM_ADDRESS = 0x7e0000n;

const POINTER_BYTES = 8;
/* the table's entries, a block of 4 KB each */
const MAP_BLOCKS = 0x1000;
const BLOCKS_PER_BANK = 16;
const BANK_BYTES = 0x10000n;
/* 00:8000, the first block of the cartridge in bank 0 */
const ROM_BLOCK = 8;
const ROM_BLOCKS = 8;
/* 00:0000 to 00:1FFF, where the console mirrors RAM's first 8 KB */
const LOW_RAM_BLOCKS = 2;
const WRAM_BANK = 0x7e;
/* RetroArch keeps the file it read beside the core's copy, and a frontend may hold more */
const MAX_HEADERS = 16;

const hex = (n: bigint) => `0x${n.toString(16)}`;

/** Blocks 00:8000 to 00:FFFF of the table, when the cartridge's header is at `header`. */
function romPointers(header: bigint): Uint8Array {
    const bytes = new Uint8Array(ROM_BLOCKS * POINTER_BYTES);
    const v = new DataView(bytes.buffer);
    for (let i = 0; i < ROM_BLOCKS; i++)
        v.setBigUint64(i * POINTER_BYTES, header - BigInt(SNES_HEADER_ADDRESS), true);
    return bytes;
}

/** The RAM a table at `table` names, or null when it isn't Snes9x's table. */
function wramNamedBy(mem: ProcessMemory, table: bigint): bigint | null {
    const bytes = mem.read(table, MAP_BLOCKS * POINTER_BYTES);
    if (!bytes) return null;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const all = (first: number, count: number, pointer: bigint) =>
        Array.from({ length: count }, (_, i) =>
            v.getBigUint64((first + i) * POINTER_BYTES, true),
        ).every(p => p === pointer);
    const wram = v.getBigUint64(WRAM_BANK * BLOCKS_PER_BANK * POINTER_BYTES, true);
    const named =
        wram !== 0n &&
        all(WRAM_BANK * BLOCKS_PER_BANK, BLOCKS_PER_BANK, wram) &&
        all((WRAM_BANK + 1) * BLOCKS_PER_BANK, BLOCKS_PER_BANK, wram + BANK_BYTES) &&
        all(0, LOW_RAM_BLOCKS, wram);
    return named && mem.read(wram, SNES_WRAM_BYTES) !== null ? wram : null;
}

/** Work RAM as a plugin reads it: 7E0000 to 7FFFFF, little-endian values. */
export class SnesMemory implements ConsoleMemory {
    readonly byteOrder = 'little';
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        /** the host address of 7E:0000 */
        readonly wramBase: bigint,
        readonly buildId: string,
        readonly commandLine: readonly string[],
    ) {}

    isValidRange(address: bigint, byteLength: number): boolean {
        return (
            address >= SNES_WRAM_ADDRESS &&
            byteLength > 0 &&
            Number.isSafeInteger(byteLength) &&
            address + BigInt(byteLength) <= SNES_WRAM_ADDRESS + BigInt(SNES_WRAM_BYTES)
        );
    }

    /** null outside work RAM */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const bytes = this.mem.read(this.wramBase + (address - SNES_WRAM_ADDRESS), byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* Snes9x's RAM is a variable of its own: it stays where it is while the core is loaded */
    }
}

const backgroundSearches = new MemorySearches();
/* The headers found, kept while their tables are searched for: a finished search is forgotten
 * after a few seconds (MemorySearches), and the second may take longer than that. */
const headersFound = new WeakMap<MemorySearches, Map<string, readonly bigint[]>>();

function headersIn(searches: MemorySearches): Map<string, readonly bigint[]> {
    const known = headersFound.get(searches) ?? new Map<string, readonly bigint[]>();
    headersFound.set(searches, known);
    return known;
}

/**
 * Work RAM in a Snes9x running `rom`, or null while it's being searched for or the core hasn't
 * loaded the cartridge: callers retry. Throws when two emulated consoles in the process run it, and
 * (RamNotFoundError) once nothing has been found for RAM_NOT_FOUND_MS.
 */
export function snesMemoryOf(
    mem: ProcessMemory,
    rom: SnesRom,
    commandLine: readonly string[],
    search: RamSearch,
): SnesMemory | null {
    const buildId = snesBuildId(rom);
    const { memPath, searches = backgroundSearches } = search;
    const key = `${memPath}:${buildId}`;
    const headers = headersIn(searches);
    const jobFor = (needle: Uint8Array, bytes: number) => () => {
        /* the core and its copy of the cartridge come after RetroArch has started */
        mem.refreshMappings?.();
        const regions = regionsAtLeast(mem, bytes);
        return search.readThroughMemory
            ? memoryJob(mem, regions, needle)
            : searchJob(memPath, regions, needle);
    };
    let at = headers.get(key);
    if (!at) {
        const hits = searches.hits(`${key}:header`, jobFor(rom.header, SNES_HEADER_ADDRESS));
        if (hits === 'pending') return null;
        guard(
            hits.length <= MAX_HEADERS,
            `${buildId}'s header is in ${hits.length} places in the emulator's memory`,
        );
        at = hits.map(h => h.at);
        if (at.length > 0) headers.set(key, at);
    }
    const tableKey = (header: bigint) => `${key}:table:${hex(header)}`;
    const found = at.map(header =>
        searches.hits(tableKey(header), jobFor(romPointers(header), MAP_BLOCKS * POINTER_BYTES)),
    );
    const tables: bigint[] = [];
    for (const hits of found) {
        if (hits === 'pending') return null;
        /* a cartridge smaller than its banks shows up again in later ones, so most hits aren't
         * bank 0's: wramNamedBy tells */
        tables.push(...hits.map(h => h.at - BigInt(ROM_BLOCK * POINTER_BYTES)));
    }
    headers.delete(key);
    const wram = oneBase([
        ...new Set(tables.map(t => wramNamedBy(mem, t)).filter(base => base !== null)),
    ]);
    if (wram === null) {
        const emptyMs = searches.emptyFor(key);
        if (emptyMs >= RAM_NOT_FOUND_MS) {
            throw new RamNotFoundError(
                `${buildId} is running, but its code wasn't found in the emulator's memory after ${Math.round(emptyMs / 1000)} s: only Snes9x is read (${at.length === 0 ? 'no copy of the cartridge' : 'no Snes9x address table'} there)`,
            );
        }
        return null;
    }
    for (const header of at) searches.forget(tableKey(header));
    searches.forget(`${key}:header`);
    searches.forget(key);
    log('%s: work RAM at %s, named by Snes9x', buildId, hex(wram));
    return new SnesMemory(mem, wram, buildId, commandLine);
}
