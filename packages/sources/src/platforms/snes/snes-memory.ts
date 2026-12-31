import createDebug from 'debug';
import { Bytes, guard } from '@mabelguide/sdk';
import { monotonicMs } from '../../clock.js';
import { regionsAtLeast } from '../common/code-search.js';
import type { ConsoleMemory, ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS, RamNotFoundError, type RamSearch } from '../common/ram-locator.js';
import { mapsPathOf, memoryJob, MemorySearches, searchJob } from '../common/ram-search.js';
import { cartridgeAreasOf, SA1, type CartridgeArea } from './sa1-areas.js';
import { SNES_HEADER_ADDRESS, snesBuildId, type SnesRom } from './snes-rom.js';
import {
    allHold,
    BANK_BYTES,
    BLOCKS_PER_BANK,
    entriesAt,
    POINTER_BYTES,
    ROM_BLOCK,
    ROM_BLOCKS,
    romPointers,
    TABLE_BYTES,
} from './snes-table.js';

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
 * RetroArch can close a game and load one without restarting, so every read checks that the table
 * still names the same RAM and leads to this cartridge's header, wherever that is now: the core
 * asks for new room for the cartridge each time. Once it hasn't for GONE_MS, the memory says it is
 * gone, and the reader ends the session and looks afresh.
 * An SA-1 cartridge has two areas more, which the same table names (sa1-areas.ts).
 */

const log = createDebug('mabel:snes');

/** Work RAM's size. */
export const SNES_WRAM_BYTES = 128 * 1024;
/** Where the console has it: banks 7E and 7F. */
export const SNES_WRAM_ADDRESS = 0x7e0000n;

/* 00:0000 to 00:1FFF, where the console mirrors RAM's first 8 KB */
const LOW_RAM_BLOCKS = 2;
const WRAM_BANK = 0x7e;
/* Snes9x's room for a cartridge, whatever its size (MAX_ROM_SIZE): a smaller region isn't it */
const ROM_BUFFER_BYTES = 0x800000;
/* RetroArch keeps the file it read beside the core's copy, and a frontend may hold more */
const MAX_HEADERS = 16;

/** How long the game may not be there, in a row, before its memory is given up. */
const GONE_MS = 5_000;
/* while it isn't there, how often the process's mappings are listed again */
const REMAP_MS = 1_000;

const hex = (n: bigint) => `0x${n.toString(16)}`;

/** Snes9x's table in the emulator, and the RAM it named when it was found. */
interface Found {
    readonly table: bigint;
    readonly wram: bigint;
}

const sameBytes = (a: Uint8Array | null, b: Uint8Array): boolean =>
    a !== null && b.every((v, i) => a[i] === v);

/** Whether the emulator runs `rom` on the RAM it was found with: the table still names that RAM,
 * and leads to the cartridge's header, which may have moved since. */
function isLoaded(mem: ProcessMemory, rom: SnesRom, { table, wram }: Found): boolean {
    const bank0 = entriesAt(mem, table, { first: 0, count: BLOCKS_PER_BANK });
    const ram = entriesAt(mem, table, WRAM_BLOCKS);
    if (!bank0 || !ram || !namesWram(bank0, ram, wram)) return false;
    const pointer = bank0.getBigUint64(ROM_BLOCK * POINTER_BYTES, true);
    if (!allHold(bank0, { first: ROM_BLOCK, count: ROM_BLOCKS }, pointer)) return false;
    /* a pointer that is no pointer (the table being cleared) must stay a 64-bit address */
    const header = BigInt.asUintN(64, pointer + BigInt(SNES_HEADER_ADDRESS));
    return sameBytes(mem.read(header, rom.header.length), rom.header);
}

/* banks 7E and 7F of the table */
const WRAM_BLOCKS = { first: WRAM_BANK * BLOCKS_PER_BANK, count: 2 * BLOCKS_PER_BANK };

/** Whether the table's bank 0 and its banks 7E and 7F name RAM at `wram`, in all 34 entries. */
const namesWram = (bank0: DataView, ram: DataView, wram: bigint): boolean =>
    allHold(bank0, { first: 0, count: LOW_RAM_BLOCKS }, wram) &&
    allHold(ram, { first: 0, count: BLOCKS_PER_BANK }, wram) &&
    allHold(ram, { first: BLOCKS_PER_BANK, count: BLOCKS_PER_BANK }, wram + BANK_BYTES);

/** The RAM a table at `table` names, or null when it isn't Snes9x's table. */
function wramNamedBy(mem: ProcessMemory, table: bigint): bigint | null {
    const bank0 = entriesAt(mem, table, { first: 0, count: BLOCKS_PER_BANK });
    const ram = entriesAt(mem, table, WRAM_BLOCKS);
    if (!bank0 || !ram) return null;
    const wram = ram.getBigUint64(0, true);
    return wram !== 0n && namesWram(bank0, ram, wram) && mem.read(wram, SNES_WRAM_BYTES) !== null
        ? wram
        : null;
}

/** Whether the table names one place for an area, all of which can be read. */
function isReadable(mem: ProcessMemory, table: bigint, area: CartridgeArea): boolean {
    const host = area.hostIn(mem, table);
    return host !== null && mem.read(host, area.bytes) !== null;
}

interface LoadedGame {
    readonly buildId: string;
    readonly commandLine: readonly string[];
    /** whether the cartridge the RAM was found with is loaded, on that RAM */
    readonly isStillLoaded: () => boolean;
    readonly areas: readonly LoadedArea[];
}

/** An area the cartridge adds, and where the emulator has it at this moment. */
interface LoadedArea extends Pick<CartridgeArea, 'address' | 'bytes'> {
    readonly host: () => bigint | null;
}

const loadedArea = (mem: ProcessMemory, table: bigint, area: CartridgeArea): LoadedArea => ({
    address: area.address,
    bytes: area.bytes,
    host: () => area.hostIn(mem, table),
});

const isWithin = (
    { address, bytes }: Pick<CartridgeArea, 'address' | 'bytes'>,
    from: bigint,
    byteLength: number,
): boolean => from >= address && from + BigInt(byteLength) <= address + BigInt(bytes);

const WORK_RAM = { address: SNES_WRAM_ADDRESS, bytes: SNES_WRAM_BYTES } as const;

/** The game's memory by the console's own addresses, little-endian values: work RAM, 7E0000 to
 * 7FFFFF, and what the cartridge adds to it. */
export class SnesMemory implements ConsoleMemory {
    readonly byteOrder = 'little';
    readonly moduleBase = 0n;
    /* since when no read found the game there, and when its mappings were last listed for it */
    private unreadSince: number | null = null;
    private remappedAt = -Infinity;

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
            byteLength > 0 &&
            Number.isSafeInteger(byteLength) &&
            [WORK_RAM, ...this.game.areas].some(area => isWithin(area, address, byteLength))
        );
    }

    /** null outside those areas, and while the cartridge isn't loaded on it */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const bytes =
            this.readLoaded(address, byteLength) ??
            /* the cartridge may have moved to memory mapped since the mappings were listed */
            (this.remap() ? this.readLoaded(address, byteLength) : null);
        this.unreadSince = bytes ? null : (this.unreadSince ?? monotonicMs());
        return bytes;
    }

    /** Whether the game has not been there for GONE_MS in a row. */
    isGone(): boolean {
        return this.unreadSince !== null && monotonicMs() - this.unreadSince >= GONE_MS;
    }

    private remap(): boolean {
        if (monotonicMs() - this.remappedAt < REMAP_MS) return false;
        this.remappedAt = monotonicMs();
        this.mem.refreshMappings?.();
        return true;
    }

    private readLoaded(address: bigint, byteLength: number): Bytes | null {
        const area = this.game.areas.find(a => isWithin(a, address, byteLength));
        const host = area ? area.host() : this.wramBase;
        if (host === null) return null;
        const start = area?.address ?? SNES_WRAM_ADDRESS;
        /* a table being cleared can hold what is no pointer: the address stays 64 bits */
        const from = BigInt.asUintN(64, host + (address - start));
        const bytes = this.mem.read(from, byteLength);
        /* asked after the read, so what was read is this cartridge's, and from where it still is */
        const isIts = this.game.isStillLoaded() && (!area || area.host() === host);
        return bytes && isIts ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* nothing to do: Snes9x's RAM is a variable of its own, so it stays where it is while the
         * core is loaded, and `read` lists the mappings again when the game isn't there */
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

function notFound(
    buildId: string,
    emptyMs: number,
    { hasCartridge, hasTable }: { readonly hasCartridge: boolean; readonly hasTable: boolean },
): RamNotFoundError {
    const seconds = Math.round(emptyMs / 1000);
    if (hasTable)
        return new RamNotFoundError(
            `${buildId} is running, and Snes9x's address table was found, but not the cartridge's own memory after ${seconds} s: this Snes9x keeps it in a way Mabel doesn't know`,
        );
    const missing = hasCartridge ? 'no Snes9x address table' : 'no copy of the cartridge';
    return new RamNotFoundError(
        `${buildId} is running, but its code wasn't found in the emulator's memory after ${seconds} s: only Snes9x is read (${missing} there)`,
    );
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
    guard(
        rom.coprocessor === null || rom.coprocessor === SA1,
        `${buildId} runs on a ${rom.coprocessor} chip, which maps memory its own way: it isn't read`,
    );
    const areas = cartridgeAreasOf(rom);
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
              searchJob(memPath, regions, needle, { mapsPath: mapsPathOf(memPath) });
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
    /* one table's search at a time: each reads the whole of the emulator's memory */
    for (const header of known.headers.filter(h => !known.tables.has(h))) {
        const hits = searches.hits(tableKey(header), jobFor(romPointers(header), TABLE_BYTES));
        if (hits === 'pending') return null;
        known.tables.set(
            header,
            hits.map(h => h.at - BigInt(ROM_BLOCK * POINTER_BYTES)),
        );
    }
    progress.delete(key);
    /* a cartridge smaller than its banks shows up again in later ones, so most hits aren't bank
     * 0's: wramNamedBy tells. A hit can be seconds old: isLoaded asks again. */
    const loaded = [...known.tables.values()].flat().flatMap(table => {
        const wram = wramNamedBy(mem, table);
        return wram !== null && isLoaded(mem, rom, { table, wram }) ? [{ table, wram }] : [];
    });
    const live = loaded.filter(({ table }) => areas.every(a => isReadable(mem, table, a)));
    guard(
        new Set(live.map(l => l.wram)).size <= 1,
        `the game's RAM is in ${live.length} places in the emulator's memory: ${buildId} runs in more than one Super Nintendo there, as RetroArch's run-ahead with a second instance does`,
    );
    const [first] = live;
    if (!first) {
        const emptyMs = searches.emptyFor(key);
        if (emptyMs >= RAM_NOT_FOUND_MS) {
            throw notFound(buildId, emptyMs, {
                hasCartridge: known.headers.length > 0,
                hasTable: loaded.length > 0,
            });
        }
        return null;
    }
    for (const header of known.headers) searches.forget(tableKey(header));
    searches.forget(`${key}:header`);
    searches.forget(key);
    log('%s: work RAM at %s, named by Snes9x', buildId, hex(first.wram));
    const isStillLoaded = () => isLoaded(mem, rom, first);
    return new SnesMemory(mem, first.wram, {
        buildId,
        commandLine,
        isStillLoaded,
        areas: areas.map(area => loadedArea(mem, first.table, area)),
    });
}
