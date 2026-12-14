import createDebug from 'debug';
import { Bytes } from '@gameslate/sdk';
import type { ConsoleMemory, MemoryRegion, ProcessMemory } from '../common/console-memory.js';
import type { RamObject } from '../platform.js';
import { RAM_NOT_FOUND_MS, type RamSearch } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import { gameCubeBuildId, type GameCubeDisc } from './gamecube-disc.js';

/*
 * A GameCube's main memory (MEM1) inside Dolphin, as RetroArch's Dolphin core runs it (#34, the
 * spike of 2026-12-14). Dolphin keeps the console's physical memory in one shared-memory object,
 * `/dev/shm/dolphin-emu.<pid>`, unlinked once mapped (so maps shows it "(deleted)"), and maps it
 * many times (its fastmem views and a flat one). MEM1 is that object's first 24 MiB: every mapping
 * at file offset 0 is a view of it, and guest 0x80000000 is its first byte, big-endian.
 *
 * No search is needed: the object is found by its name. Copies of the disc header also sit in
 * RetroArch's heap, so only the object is read. The game has booted once MEM1 starts with its
 * disc's header (Dolphin puts the first bytes of the disc at 0x80000000 as the console's boot
 * does), and that is checked against the disc on the command line before a plugin reads it.
 */

const log = createDebug('gameslate:gamecube');

/** MEM1's size: the GameCube's 24 MiB of main memory. */
export const GAMECUBE_MEM1_BYTES = 24 * 1024 * 1024;
/** Where MEM1 starts in the guest's cached address space, where a game's pointers point. */
export const GAMECUBE_MEM1_ADDRESS = 0x80000000n;
/* the game id, disc number and revision, as the disc's header has them and MEM1 starts with them */
const BOOT_HEADER_BYTES = 8;

/* Dolphin's name for the object, as /proc/<pid>/maps shows it once unlinked */
const DOLPHIN_SHM = /^\/dev\/shm\/dolphin-emu\.\d+(?: \(deleted\))?$/;

/** Dolphin's memory object, MEM1 at its start. */
export const DOLPHIN_RAM_OBJECT: RamObject = {
    name: DOLPHIN_SHM,
    label: '/dev/shm/dolphin-emu.<pid>',
    bytes: GAMECUBE_MEM1_BYTES,
};

const hex = (n: bigint) => `0x${n.toString(16)}`;

/* A whole view of MEM1: a mapping of Dolphin's object from its first byte, at least MEM1 long. */
function isMem1View(region: MemoryRegion): boolean {
    const { shared } = region;
    return (
        shared !== undefined &&
        shared.fileOffset === 0n &&
        shared.path !== undefined &&
        DOLPHIN_SHM.test(shared.path) &&
        region.end - region.start >= BigInt(GAMECUBE_MEM1_BYTES)
    );
}

/**
 * Where a view of MEM1 starts in the emulator's memory, or null when Dolphin hasn't made its
 * memory yet. Throws when there are two such objects: which one the game runs in can't be told.
 */
export function findGameCubeMem1(mem: ProcessMemory): bigint | null {
    const views = mem.regions().filter(isMem1View);
    const objects = new Set(views.map(v => v.shared?.id));
    if (objects.size > 1) {
        throw new Error(
            `the game's RAM is in ${objects.size} places (${objects.size} Dolphin memory objects), so which one the game uses can't be told`,
        );
    }
    return views[0]?.start ?? null;
}

/** MEM1 as a plugin reads it: addresses 0x80000000 to 0x817fffff, big-endian values. */
export class GameCubeMemory implements ConsoleMemory {
    readonly byteOrder = 'big';
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        /** the host address of guest 0x80000000 */
        readonly mem1Base: bigint,
        readonly buildId: string,
        readonly commandLine: readonly string[],
    ) {}

    isValidRange(address: bigint, byteLength: number): boolean {
        return (
            address >= GAMECUBE_MEM1_ADDRESS &&
            byteLength > 0 &&
            Number.isSafeInteger(byteLength) &&
            address + BigInt(byteLength) <= GAMECUBE_MEM1_ADDRESS + BigInt(GAMECUBE_MEM1_BYTES)
        );
    }

    /** null outside MEM1 */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const bytes = this.mem.read(this.mem1Base + (address - GAMECUBE_MEM1_ADDRESS), byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* Dolphin maps MEM1 once, when the core starts, and never moves it */
    }
}

/* the bytes the disc's header starts with, as MEM1 holds them once the game booted */
function bootHeaderOf(disc: GameCubeDisc): Uint8Array {
    const out = new Uint8Array(BOOT_HEADER_BYTES);
    out.set([...disc.gameId].map(c => c.charCodeAt(0)));
    out[6] = disc.discNumber;
    out[7] = disc.revision;
    return out;
}

const backgroundSearches = new MemorySearches();

/**
 * MEM1 in a Dolphin process running `disc`, or null while Dolphin hasn't made it or the game
 * hasn't booted: callers retry. Throws once it hasn't been found for RAM_NOT_FOUND_MS, and when
 * it can't be told where it is (findGameCubeMem1). `search.searches` only keeps the time it was
 * first missed.
 */
export function gameCubeMemoryOf(
    mem: ProcessMemory,
    disc: GameCubeDisc,
    commandLine: readonly string[],
    search: RamSearch,
): GameCubeMemory | null {
    const buildId = gameCubeBuildId(disc);
    const searches = search.searches ?? backgroundSearches;
    const key = `${search.memPath}:gamecube:${buildId}`;
    /* the core makes its memory when it loads the game, after RetroArch has started */
    mem.refreshMappings?.();
    const base = findGameCubeMem1(mem);
    const expected = bootHeaderOf(disc);
    const head = base === null ? null : mem.read(base, BOOT_HEADER_BYTES);
    const booted = head !== null && expected.every((b, i) => head[i] === b);
    if (base === null || !booted) {
        if (searches.emptyFor(key) >= RAM_NOT_FOUND_MS) {
            const seen =
                base === null
                    ? 'the emulator has no Dolphin memory object (/dev/shm/dolphin-emu.<pid>)'
                    : "Dolphin's MEM1 doesn't start with the disc's header";
            throw new Error(
                `${buildId} is running, but its code wasn't found in the emulator's memory after ${RAM_NOT_FOUND_MS / 1000} s: ${seen}`,
            );
        }
        return null;
    }
    searches.forget(key);
    log('%s: MEM1 at %s, starting with the disc header', buildId, hex(base));
    return new GameCubeMemory(mem, base, buildId, commandLine);
}
