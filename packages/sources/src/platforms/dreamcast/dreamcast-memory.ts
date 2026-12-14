import createDebug from 'debug';
import { Bytes } from '@gameslate/sdk';
import type { ConsoleMemory, MemoryRegion, ProcessMemory } from '../common/console-memory.js';
import type { RamObject } from '../platform.js';
import { RAM_NOT_FOUND_MS, type RamSearch } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import { dreamcastBuildId, IP_BIN_META_BYTES, type DreamcastDisc } from './dreamcast-disc.js';

/*
 * A Dreamcast's main RAM inside Flycast, as RetroArch's Flycast core runs it (#34, the spike of
 * 2026-12-14). Flycast keeps the console's memory in one shared-memory object it opens by a
 * fixed name, `/dev/shm/dcnzorz_mem`, and unlinks at once (so maps shows it "(deleted)"): main
 * RAM is its first 16 MiB, then VRAM (0x1000000) and sound RAM (0x1800000), and Flycast maps it
 * many times to build the console's address space. Guest 0x8C000000 is the object's first byte,
 * little-endian.
 *
 * No search is needed: the object is found by its name, and only it is read (RetroArch's heap
 * holds copies of IP.BIN). The name has no pid in it, so it says nothing about which Flycast made
 * it: two objects in one process are refused. The game has booted once RAM holds its disc's
 * IP.BIN at 0x8C008000, where the boot ROM loads it, checked against the disc on the command line.
 */

const log = createDebug('gameslate:dreamcast');

/** Main RAM's size: the Dreamcast's 16 MiB. */
export const DREAMCAST_RAM_BYTES = 16 * 1024 * 1024;
/** Where main RAM starts in the guest's cached (P1) address space, where a game's pointers point. */
export const DREAMCAST_RAM_ADDRESS = 0x8c000000n;
/** Where the boot ROM loads IP.BIN. */
export const IP_BIN_ADDRESS = 0x8c008000n;

/* Flycast's name for the object, as /proc/<pid>/maps shows it once unlinked */
const FLYCAST_SHM = /^\/dev\/shm\/dcnzorz_mem(?: \(deleted\))?$/;

/** Flycast's memory object, main RAM at its start. */
export const FLYCAST_RAM_OBJECT: RamObject = {
    name: FLYCAST_SHM,
    label: '/dev/shm/dcnzorz_mem',
    bytes: DREAMCAST_RAM_BYTES,
};

const hex = (n: bigint) => `0x${n.toString(16)}`;

/* A whole view of main RAM: a mapping of Flycast's object from its first byte, at least RAM long. */
function isRamView(region: MemoryRegion): boolean {
    const { shared } = region;
    return (
        shared !== undefined &&
        shared.fileOffset === 0n &&
        shared.path !== undefined &&
        FLYCAST_SHM.test(shared.path) &&
        region.end - region.start >= BigInt(DREAMCAST_RAM_BYTES)
    );
}

/**
 * Where a view of main RAM starts in the emulator's memory, or null when Flycast hasn't made its
 * memory yet. Throws when there are two such objects: which one the game runs in can't be told.
 */
export function findDreamcastRam(mem: ProcessMemory): bigint | null {
    const views = mem.regions().filter(isRamView);
    const objects = new Set(views.map(v => v.shared?.id));
    if (objects.size > 1) {
        throw new Error(
            `the game's RAM is in ${objects.size} places (${objects.size} Flycast memory objects), so which one the game uses can't be told`,
        );
    }
    return views[0]?.start ?? null;
}

/** Main RAM as a plugin reads it: addresses 0x8C000000 to 0x8CFFFFFF, little-endian values. */
export class DreamcastMemory implements ConsoleMemory {
    readonly byteOrder = 'little';
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        /** the host address of guest 0x8C000000 */
        readonly ramBase: bigint,
        readonly buildId: string,
        readonly commandLine: readonly string[],
    ) {}

    isValidRange(address: bigint, byteLength: number): boolean {
        return (
            address >= DREAMCAST_RAM_ADDRESS &&
            byteLength > 0 &&
            Number.isSafeInteger(byteLength) &&
            address + BigInt(byteLength) <= DREAMCAST_RAM_ADDRESS + BigInt(DREAMCAST_RAM_BYTES)
        );
    }

    /** null outside main RAM */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const bytes = this.mem.read(this.ramBase + (address - DREAMCAST_RAM_ADDRESS), byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* Flycast maps its memory once, when the core starts, and never moves it */
    }
}

const backgroundSearches = new MemorySearches();

/**
 * Main RAM in a Flycast process running `disc`, or null while Flycast hasn't made it or the game
 * hasn't booted: callers retry. Throws once it hasn't been found for RAM_NOT_FOUND_MS, and when
 * it can't be told where it is (findDreamcastRam). `search.searches` only keeps the time it was
 * first missed.
 */
export function dreamcastMemoryOf(
    mem: ProcessMemory,
    disc: DreamcastDisc,
    commandLine: readonly string[],
    search: RamSearch,
): DreamcastMemory | null {
    const buildId = dreamcastBuildId(disc);
    const searches = search.searches ?? backgroundSearches;
    const key = `${search.memPath}:dreamcast:${buildId}`;
    /* the core makes its memory when it loads the game, after RetroArch has started */
    mem.refreshMappings?.();
    const base = findDreamcastRam(mem);
    const ipBin =
        base === null
            ? null
            : mem.read(base + (IP_BIN_ADDRESS - DREAMCAST_RAM_ADDRESS), IP_BIN_META_BYTES);
    const booted = ipBin !== null && disc.ipBin.every((b, i) => ipBin[i] === b);
    if (base === null || !booted) {
        if (searches.emptyFor(key) >= RAM_NOT_FOUND_MS) {
            const seen =
                base === null
                    ? 'the emulator has no Flycast memory object (/dev/shm/dcnzorz_mem)'
                    : "Flycast's RAM doesn't hold the disc's IP.BIN at 0x8c008000";
            throw new Error(
                `${buildId} is running, but its code wasn't found in the emulator's memory after ${RAM_NOT_FOUND_MS / 1000} s: ${seen}`,
            );
        }
        return null;
    }
    searches.forget(key);
    log('%s: RAM at %s, holding the disc IP.BIN', buildId, hex(base));
    return new DreamcastMemory(mem, base, buildId, commandLine);
}
