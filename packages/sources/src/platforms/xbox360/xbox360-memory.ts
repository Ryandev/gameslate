import createDebug from 'debug';
import { Bytes } from '@gameslate/sdk';
import type { ConsoleMemory, MemoryRegion, ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS, type RamSearch } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import { xbox360BuildId } from './xbox360-disc.js';
import type { Xex } from './xex.js';

/*
 * An Xbox 360's memory inside Xenia (the Windows build, under Wine/Proton; #34, the run of
 * 2026-12-14). Xenia's Memory::Initialize (src/xenia/memory.cc) makes one file mapping of 4 GiB
 * of guest virtual space plus 512 MiB of physical memory, and maps views of it at the first
 * power of two from 4 GiB up where they fit (`mapping_base_`, 0x2_0000_0000 in that run). Guest
 * virtual address A is at mapping_base_ + A, its view's file offset A below 0x7F000000 and in
 * the executable's heap (0x80000000 up); the physical views (0xA0000000 up, and 0x7F000000) map the physical part, at file offset
 * 0x1_0000_0000. Under Wine the mapping is a memfd (`/memfd:wine-mapping`) mapped shared.
 * Memory::TranslateVirtual adds 0x1000 to an address from 0xE0000000 up on Windows (the 64 KiB
 * allocation granularity), and so does this.
 *
 * Which game: the PE image at the executable's load address (from its XEX header) has the
 * checksum and timestamp the disc's `default.xex` names. That's checked before a plugin reads.
 */

const log = createDebug('gameslate:xbox360');

/** Where Xenia's views of the guest can start: a power of two from 4 GiB. */
const MIN_BASE_SHIFT = 32n;
/** The views that map the file at their own guest address: the virtual heaps below 0x7F000000
 * and the executable's 64 KiB heap (its 4 KiB heap at 0x90000000 maps the same file offsets). */
const IDENTITY_VIEWS: readonly (readonly [bigint, bigint])[] = [
    [0n, 0x7f000000n],
    [0x80000000n, 0x90000000n],
];
/** The guest's 32-bit address space. */
export const XBOX360_ADDRESS_SPACE_BYTES = 1n << 32n;
/** From here, Xenia on Windows keeps a guest address 0x1000 further on in its views. */
export const XBOX360_OFFSET_HEAP_START = 0xe0000000n;
const OFFSET_HEAP_HOST_SHIFT = 0x1000n;

/* the PE headers read to check the game: the DOS header's e_lfanew, the PE signature, the file
 * header's TimeDateStamp and the optional header's CheckSum */
const DOS_HEADER_BYTES = 0x40;
const E_LFANEW_OFFSET = 0x3c;
const PE_SIGNATURE = 0x00004550;
const PE_TIMESTAMP_OFFSET = 8;
const PE_CHECKSUM_OFFSET = 24 + 64;
const PE_MAX_LFANEW = 0x1000;

const hex = (n: bigint | number) => `0x${n.toString(16)}`;

const isPowerOfTwo = (n: bigint) => n > 0n && (n & (n - 1n)) === 0n;

/* Where a mapping would put guest 0: the host address its file offset 0 is at, when it's a
 * virtual view (file offset = guest address) at a base Xenia could have chosen. */
function baseOf(region: MemoryRegion): bigint | null {
    const { shared } = region;
    if (
        !shared ||
        !IDENTITY_VIEWS.some(([lo, hi]) => shared.fileOffset >= lo && shared.fileOffset < hi)
    )
        return null;
    const base = region.start - shared.fileOffset;
    return base >= 1n << MIN_BASE_SHIFT && isPowerOfTwo(base) ? base : null;
}

/** Each place a Xenia guest could start in the process, by the memory object behind it. */
export function xeniaGuestBases(mem: ProcessMemory): bigint[] {
    const bases = new Map<string, bigint>();
    for (const region of mem.regions()) {
        const base = baseOf(region);
        if (base !== null && region.shared) bases.set(`${region.shared.id}@${base}`, base);
    }
    return [...new Set(bases.values())];
}

/** The Xbox 360's guest memory as a plugin reads it: 32-bit guest addresses, big-endian. */
export class Xbox360Memory implements ConsoleMemory {
    readonly byteOrder = 'big';
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        /** the host address of guest 0 (Xenia's virtual_membase_) */
        readonly guestBase: bigint,
        readonly buildId: string,
        readonly commandLine: readonly string[],
    ) {}

    /** inside the 32-bit guest, and not across 0xE0000000, where Xenia's views shift: shifted,
     * the guest's last 0x1000 bytes would be past the view, in Xenia's physical memory */
    isValidRange(address: bigint, byteLength: number): boolean {
        if (address < 0n || byteLength <= 0 || !Number.isSafeInteger(byteLength)) return false;
        const end = address + BigInt(byteLength);
        return address >= XBOX360_OFFSET_HEAP_START
            ? end <= XBOX360_ADDRESS_SPACE_BYTES - OFFSET_HEAP_HOST_SHIFT
            : end <= XBOX360_OFFSET_HEAP_START;
    }

    /** null outside the guest, and where Xenia can't be read (a page never mapped) */
    read(address: bigint, byteLength: number): Bytes | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const shift = address >= XBOX360_OFFSET_HEAP_START ? OFFSET_HEAP_HOST_SHIFT : 0n;
        const bytes = this.mem.read(this.guestBase + address + shift, byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    /* Xenia maps its views once, when it starts: committing guest pages changes their protection,
     * not where they are */
    refreshMappings(): void {}
}

type PeCheck = { kind: 'none' } | { kind: 'match' } | { kind: 'other'; seen: string };

/* Whether the PE image at the executable's load address is the disc's: none there yet, the
 * disc's, or another (a title update Xenia applied, another game) */
function checkPe(memory: Xbox360Memory, xex: Xex): PeCheck {
    const base = BigInt(xex.imageBase);
    const dos = memory.read(base, DOS_HEADER_BYTES);
    if (!dos || dos.data[0] !== 0x4d || dos.data[1] !== 0x5a) return { kind: 'none' };
    const lfanew = dos.readUInt32LE(E_LFANEW_OFFSET);
    if (lfanew > PE_MAX_LFANEW) return { kind: 'none' };
    const pe = memory.read(base + BigInt(lfanew), PE_CHECKSUM_OFFSET + 4);
    if (!pe || pe.readUInt32LE(0) !== PE_SIGNATURE) return { kind: 'none' };
    const timestamp = pe.readUInt32LE(PE_TIMESTAMP_OFFSET);
    const checksum = pe.readUInt32LE(PE_CHECKSUM_OFFSET);
    return timestamp === xex.peTimestamp && checksum === xex.peChecksum
        ? { kind: 'match' }
        : { kind: 'other', seen: `checksum ${hex(checksum)}, timestamp ${hex(timestamp)}` };
}

const backgroundSearches = new MemorySearches();

/**
 * The guest memory of a Xenia process running `xex`'s game, or null while Xenia hasn't loaded it:
 * callers retry. Throws when the code at the executable's load address is another executable's
 * (a title update Xenia applied: its code isn't the disc's), when two places hold the game, and
 * once it hasn't been found for RAM_NOT_FOUND_MS. `search.searches` only keeps the time it was
 * first missed.
 */
export function xbox360MemoryOf(
    mem: ProcessMemory,
    xex: Xex,
    commandLine: readonly string[],
    search: RamSearch,
): Xbox360Memory | null {
    const buildId = xbox360BuildId(xex);
    const searches = search.searches ?? backgroundSearches;
    const key = `${search.memPath}:xbox360:${buildId}`;
    mem.refreshMappings?.();
    const found: Xbox360Memory[] = [];
    let other: string | null = null;
    for (const base of xeniaGuestBases(mem)) {
        const memory = new Xbox360Memory(mem, base, buildId, commandLine);
        const check = checkPe(memory, xex);
        if (check.kind === 'match') found.push(memory);
        if (check.kind === 'other') other ??= check.seen;
    }
    /* another executable is a title update only where no place holds the disc's */
    if (found.length === 0 && other !== null) {
        throw new Error(
            `${buildId} is running, but the code at ${hex(xex.imageBase)} isn't its disc's executable (${other}; the disc's is checksum ${hex(xex.peChecksum)}, timestamp ${hex(xex.peTimestamp)}): a title update Xenia applied, which no plugin has verified`,
        );
    }
    const [memory, ...others] = found;
    if (others.length > 0) {
        throw new Error(
            `the game's RAM is in ${found.length} places (Xenia guests at ${found.map(m => hex(m.guestBase)).join(', ')}), so which one the game uses can't be told`,
        );
    }
    if (!memory) {
        if (searches.emptyFor(key) >= RAM_NOT_FOUND_MS) {
            throw new Error(
                `${buildId} is running, but its code wasn't found in the emulator's memory after ${RAM_NOT_FOUND_MS / 1000} s: Xenia holds the game's executable at ${hex(xex.imageBase)} once it has loaded it, and this process has none`,
            );
        }
        return null;
    }
    searches.forget(key);
    log(
        '%s: Xenia guest at %s, the executable at %s',
        buildId,
        hex(memory.guestBase),
        hex(xex.imageBase),
    );
    return memory;
}
