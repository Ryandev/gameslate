import createDebug from 'debug';
import { Bytes, guard } from '@gameslate/sdk';
import { regionsAtLeast } from '../common/code-search.js';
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
 * All 42 of those entries must agree. The emulator reads the game's memory through this table, so
 * what it names is the RAM the game runs on, not a copy (a save state, rewind) that looks like it.
 * RetroArch can load another game without restarting, so every read checks that the table still
 * leads to this cartridge's header.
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
/* Snes9x's room for a cartridge, whatever its size (MAX_ROM_SIZE): a smaller region isn't it */
const ROM_BUFFER_BYTES = 0x800000;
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

/** Where a cartridge's header is in the emulator, and the table that leads to it. */
interface Found {
    readonly header: bigint;
    readonly table: bigint;
}

const sameBytes = (a: Uint8Array | null, b: Uint8Array): boolean =>
    a !== null && b.every((v, i) => a[i] === v);

/** Whether the emulator still runs `rom` where it was found: another game loaded since is told by
 * the table's pointers to bank 0, or by the header they lead to. */
const isLoaded = (mem: ProcessMemory, rom: SnesRom, { header, table }: Found): boolean =>
    sameBytes(
        mem.read(table + BigInt(ROM_BLOCK * POINTER_BYTES), ROM_BLOCKS * POINTER_BYTES),
        romPointers(header),
    ) && sameBytes(mem.read(header, rom.header.length), rom.header);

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

interface LoadedGame {
    readonly buildId: string;
    readonly commandLine: readonly string[];
    /** whether the cartridge the RAM was found with is still the one loaded */
    readonly isStillLoaded: () => boolean;
}

/** Work RAM as a plugin reads it: 7E0000 to 7FFFFF, little-endian values. */
export class SnesMemory implements ConsoleMemory {
    readonly byteOrder = 'little';
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        /** the host address of 7E:0000 */
        readonly wramBase: bigint,
        private readonly game: LoadedGame,
    ) {}

    get buildId(): string {
        return this.game.buildId;
    }

    get commandLine(): readonly string[] {
        return this.game.commandLine;
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        return (
            address >= SNES_WRAM_ADDRESS &&
            byteLength > 0 &&
            Number.isSafeInteger(byteLength) &&
            address + BigInt(byteLength) <= SNES_WRAM_ADDRESS + BigInt(SNES_WRAM_BYTES)
        );
    }

    /** null outside work RAM, and once another cartridge is loaded */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const bytes = this.mem.read(this.wramBase + (address - SNES_WRAM_ADDRESS), byteLength);
        /* asked after the read, so what was read is this cartridge's */
        return bytes && this.game.isStillLoaded() ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* Snes9x's RAM is a variable of its own: it stays where it is while the core is loaded */
    }
}

const backgroundSearches = new MemorySearches();
/*
 * What a run's searches have found so far. A finished search is forgotten after a few seconds
 * (MemorySearches) and the next may take longer than that, so each one's hits are kept here until
 * every header's table has been searched for: two headers would otherwise start each other's
 * search again for ever.
 */
interface Progress {
    readonly headers: readonly bigint[];
    readonly tables: Map<bigint, readonly bigint[]>;
}
const progressOf = new WeakMap<MemorySearches, Map<string, Progress>>();

function progressIn(searches: MemorySearches): Map<string, Progress> {
    const known = progressOf.get(searches) ?? new Map<string, Progress>();
    progressOf.set(searches, known);
    return known;
}

const notFound = (buildId: string, emptyMs: number, missing: string): RamNotFoundError =>
    new RamNotFoundError(
        `${buildId} is running, but its code wasn't found in the emulator's memory after ${Math.round(emptyMs / 1000)} s: only Snes9x is read (${missing} there)`,
    );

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
    guard(
        rom.coprocessor === null,
        `${buildId} runs on a ${rom.coprocessor} chip, which maps memory its own way: it isn't read`,
    );
    const { memPath, searches = backgroundSearches } = search;
    const key = `${memPath}:${buildId}`;
    const progress = progressIn(searches);
    const jobFor = (needle: Uint8Array, bytes: number) => () => {
        /* the core and its copy of the cartridge come after RetroArch has started */
        mem.refreshMappings?.();
        const regions = regionsAtLeast(mem, bytes);
        return search.readThroughMemory
            ? memoryJob(mem, regions, needle)
            : /* RetroArch frees memory of its own while it starts, so a region can go meanwhile */
              searchJob(memPath, regions, needle, {
                  mapsPath: memPath.replace(/\/mem$/, '/maps'),
              });
    };
    let known = progress.get(key);
    if (!known) {
        const hits = searches.hits(`${key}:header`, jobFor(rom.header, ROM_BUFFER_BYTES));
        if (hits === 'pending') return null;
        guard(
            hits.length <= MAX_HEADERS,
            `${buildId}'s header is in ${hits.length} places in the emulator's memory`,
        );
        known = { headers: hits.map(h => h.at), tables: new Map() };
        if (hits.length > 0) progress.set(key, known);
    }
    const tableKey = (header: bigint) => `${key}:table:${hex(header)}`;
    let isPending = false;
    for (const header of known.headers.filter(h => !known.tables.has(h))) {
        const hits = searches.hits(
            tableKey(header),
            jobFor(romPointers(header), MAP_BLOCKS * POINTER_BYTES),
        );
        if (hits === 'pending') isPending = true;
        else
            known.tables.set(
                header,
                hits.map(h => h.at - BigInt(ROM_BLOCK * POINTER_BYTES)),
            );
    }
    if (isPending) return null;
    progress.delete(key);
    /* a cartridge smaller than its banks shows up again in later ones, so most hits aren't bank
     * 0's: wramNamedBy tells. A hit can be seconds old: isLoaded asks again. */
    const live = [...known.tables].flatMap(([header, tables]) =>
        tables.flatMap(table => {
            const wram = wramNamedBy(mem, table);
            const at = { header, table };
            return wram !== null && isLoaded(mem, rom, at) ? [{ wram, at }] : [];
        }),
    );
    guard(
        new Set(live.map(l => l.wram)).size <= 1,
        `the game's RAM is in ${live.length} places in the emulator's memory: ${buildId} runs in more than one Super Nintendo there, as RetroArch's run-ahead with a second instance does`,
    );
    const [first] = live;
    if (!first) {
        const emptyMs = searches.emptyFor(key);
        if (emptyMs >= RAM_NOT_FOUND_MS) {
            const missing =
                known.headers.length === 0 ? 'no copy of the cartridge' : 'no Snes9x address table';
            throw notFound(buildId, emptyMs, missing);
        }
        return null;
    }
    for (const header of known.headers) searches.forget(tableKey(header));
    searches.forget(`${key}:header`);
    searches.forget(key);
    log('%s: work RAM at %s, named by Snes9x', buildId, hex(first.wram));
    const isStillLoaded = () => isLoaded(mem, rom, first.at);
    return new SnesMemory(mem, first.wram, { buildId, commandLine, isStillLoaded });
}
