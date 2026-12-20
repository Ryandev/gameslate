import createDebug from 'debug';
import { Bytes, guard } from '@gameslate/sdk';
import type { ConsoleMemory, MemoryRegion, ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS, type RamSearch } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';

/*
 * A PlayStation 3's memory inside RPCS3 (#34, the spike of 2026-12-14). RPCS3 reserves the
 * guest's 32-bit address space at a 4 GiB-aligned host address (vm::g_base_addr, usually
 * 0x3_0000_0000, but it steps up 4 GiB at a time when that's taken) and maps the same memory
 * again 4 GiB above it (vm::g_sudo_addr), where every allocated page is readable; in the first
 * view some are read-only or have no access. Both views are pieces of one anonymous memfd, mapped
 * only where the guest has allocated, so a read of an unallocated guest page fails (EIO).
 *
 * Finding it: the game's PPU executable sits at guest 0x10000, so its ELF header (64-bit,
 * big-endian, OS ABI 0x66: CellOS LV-2) is at base + 0x10000 and at the mirror + 0x10000, and,
 * in the spike's run, nowhere else at a 4 GiB step. Reads go through the mirror.
 */

const log = createDebug('gameslate:ps3');

/** How far apart RPCS3's two views of the guest are, and how its reservations are aligned. */
export const PS3_RESERVATION_BYTES = 1n << 32n;
/** The guest's address space: 32-bit addresses. */
export const PS3_ADDRESS_SPACE_BYTES = 1n << 32n;
/** Where a PS3 game's executable is loaded in the guest. */
export const PS3_ELF_ADDRESS = 0x10000n;
/** The start of its ELF header: ELF, 64-bit, big-endian, version 1, OS ABI CellOS LV-2. */
export const PS3_ELF_HEADER = Uint8Array.of(0x7f, 0x45, 0x4c, 0x46, 0x02, 0x02, 0x01, 0x66);

/* the ELF header's identification and its type, machine and version fields */
const LOGGED_HEAD_BYTES = 24;

const hex = (n: bigint) => `0x${n.toString(16)}`;

interface HeaderHit {
    at: bigint;
    region: MemoryRegion;
}

/* Each address at a 4 GiB step + 0x10000 inside a mapping of shared memory: where a view of the
 * guest would have the executable's header. Guest memory is always a memfd's (`rw-s`/`r--s`). */
function headerAddresses(regions: readonly MemoryRegion[]): HeaderHit[] {
    const out: HeaderHit[] = [];
    const length = BigInt(PS3_ELF_HEADER.length);
    for (const region of regions) {
        if (!region.shared) continue;
        const above = region.start - PS3_ELF_ADDRESS;
        let step = above <= 0n ? 0n : (above + PS3_RESERVATION_BYTES - 1n) / PS3_RESERVATION_BYTES;
        for (; ; step++) {
            const at = step * PS3_RESERVATION_BYTES + PS3_ELF_ADDRESS;
            if (at + length > region.end) break;
            out.push({ at, region });
        }
    }
    return out;
}

function isHeader(bytes: Uint8Array | null): boolean {
    return bytes !== null && PS3_ELF_HEADER.every((b, i) => bytes[i] === b);
}

/* where in its memfd a hit's bytes are */
function backingOf(hit: HeaderHit): string {
    const { shared } = hit.region;
    return shared ? `${shared.id}@${hex(shared.fileOffset + (hit.at - hit.region.start))}` : '';
}

/**
 * Where the writable view of the guest starts, or null when no game's executable is in memory
 * (RPCS3 hasn't loaded the game yet, or this process isn't the one holding the guest). Throws
 * when the header is in more than one reservation, or a pair 4 GiB apart isn't one memory.
 */
export function findPs3GuestBase(mem: ProcessMemory): bigint | null {
    const hits = headerAddresses(mem.regions()).filter(h =>
        isHeader(mem.read(h.at, PS3_ELF_HEADER.length)),
    );
    const hitAt = new Map(hits.map(h => [h.at, h]));
    /* the writable view of each reservation: no view above it (its read-only twin, when that's
     * readable at all, is 4 GiB below) */
    const mirrors = hits.filter(h => !hitAt.has(h.at + PS3_RESERVATION_BYTES));
    for (const mirror of mirrors) {
        const twin = hitAt.get(mirror.at - PS3_RESERVATION_BYTES);
        /* eslint-disable-next-line gameslate/no-manual-guard -- the message names the narrowed twin; a guard() closure can't narrow it */
        if (twin && backingOf(twin) !== backingOf(mirror)) {
            throw new Error(
                `the PS3's executable header at ${hex(twin.at)} and ${hex(mirror.at)}, 4 GiB apart, isn't one memory (${backingOf(twin)}, ${backingOf(mirror)}), so which is the guest's can't be told`,
            );
        }
    }
    const [mirror, ...others] = mirrors;
    if (!mirror) return null;
    guard(
        others.length <= 0,
        `the game's RAM is in ${mirrors.length} places (the PS3's executable header at ${mirrors.map(m => hex(m.at)).join(', ')}), so which one the game uses can't be told`,
    );
    return mirror.at - PS3_ELF_ADDRESS;
}

/** The PS3's guest memory as a plugin reads it: 32-bit guest addresses, big-endian values. */
export class Ps3Memory implements ConsoleMemory {
    readonly byteOrder = 'big';
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        /** the host address of guest 0 in RPCS3's writable view */
        readonly guestBase: bigint,
        readonly buildId: string,
        readonly commandLine: readonly string[],
    ) {}

    isValidRange(address: bigint, byteLength: number): boolean {
        return (
            address >= 0n &&
            byteLength > 0 &&
            Number.isSafeInteger(byteLength) &&
            address + BigInt(byteLength) <= PS3_ADDRESS_SPACE_BYTES
        );
    }

    /** null outside the 32-bit guest, and where the guest hasn't allocated the page */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const bytes = this.mem.read(this.guestBase + address, byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    /* RPCS3 maps a guest page when the game allocates it: a plugin reading a heap the game made
     * after the attach asks for the mappings again */
    refreshMappings(): void {
        this.mem.refreshMappings?.();
    }
}

const backgroundSearches = new MemorySearches();

/**
 * The PS3's guest memory in an RPCS3 process, or null while the game's executable isn't in it:
 * callers retry. Throws once it hasn't been found for RAM_NOT_FOUND_MS, and when it can't be
 * told where it is (findPs3GuestBase). `search.searches` only keeps the time it was first missed.
 */
export function ps3MemoryOf(
    mem: ProcessMemory,
    buildId: string,
    commandLine: readonly string[],
    search: RamSearch,
): Ps3Memory | null {
    const searches = search.searches ?? backgroundSearches;
    const key = `${search.memPath}:ps3:${buildId}`;
    mem.refreshMappings?.();
    const guestBase = findPs3GuestBase(mem);
    if (guestBase === null) {
        /* the time, not how long it has been, goes in the message: it's asked every poll, and the
         * player is told each new message */
        guard(
            !(searches.emptyFor(key) >= RAM_NOT_FOUND_MS),
            `${buildId} is running, but its code wasn't found in the emulator's memory after ${RAM_NOT_FOUND_MS / 1000} s: RPCS3 holds the game's executable at guest ${hex(PS3_ELF_ADDRESS)} once it has loaded it, and this process has none`,
        );
        return null;
    }
    searches.forget(key);
    const memory = new Ps3Memory(mem, guestBase, buildId, commandLine);
    /* what a plugin would read there, through the view it reads: the header and the ELF's type,
     * machine (0x15, PowerPC 64) and version */
    const head = memory.read(PS3_ELF_ADDRESS, LOGGED_HEAD_BYTES);
    log(
        '%s: guest memory at %s; guest %s reads %s',
        buildId,
        hex(guestBase),
        hex(PS3_ELF_ADDRESS),
        head ? Buffer.from(head.data).toString('hex') : 'nothing',
    );
    return memory;
}
