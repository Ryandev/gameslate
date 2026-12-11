import { Bytes } from '@gameslate/sdk';
import {
    SIGNATURE_BYTES,
    type BootCodeHit,
    type ConsoleMemory,
    type MemoryRegion,
    type ProcessMemory,
    type RamAnchor,
} from './n64.js';
import {
    KSEG_MASK,
    LATER_EXE_OFFSET,
    PSX_EXE_HEADER_BYTES,
    PSX_EXE_MAGIC_BYTES,
    PSX_ISO_SECTOR_BYTES,
    PSX_RAM_BYTES,
    PSX_RAW_SECTOR_BYTES,
    psxBuildId,
    type PsxDisc,
} from './psx-disc.js';

/*
 * Reading an emulated PlayStation (PSX) console's 2 MB main RAM from inside the emulator's
 * process, so a plugin reads guest addresses (0x80000000…) the same way whichever emulator runs
 * the game (Beetle PSX / mednafen_psx_hw, SwanStation / DuckStation, PCSX-ReARMed).
 *
 * Finding it: the BIOS copies the disc's boot PS-X EXE (`psx-disc.ts`) to its load address, so
 * its code marks where RAM starts. The R3000A is little-endian, so x86-64 emulators hold RAM in
 * native byte order without word swapping.
 * Fastmem emulators map the console's four 2 MB hardware RAM mirrors (`0x000000..0x7fffff`) from
 * one shared `memfd`/`/dev/shm` inode (`rw-s`); `livePsxRamBases` collapses aliases of the same
 * kernel backing offset into one base while keeping independent copies distinct.
 */

const KSEG0 = 0x80000000n;
const KSEG1 = 0xa0000000n;
const SIGN_EXTENDED = 0xffffffff00000000n;
const SCAN_CHUNK_BYTES = 16 * 1024 * 1024;

/* A plugin's `ramAnchor` (the sdk's N64RamAnchor): for a PSX game its `romOffset` is an offset
 * into the boot PS-X EXE file, not into a ROM. An address past the 2 MB RAM is the plugin's
 * mistake, so it throws rather than never matching. */
function pluginAnchor(anchor: NonNullable<PsxDisc['ramAnchor']>): RamAnchor {
    const ramOffset = (anchor.ramAddress & KSEG_MASK) >>> 0;
    if (ramOffset + SIGNATURE_BYTES > PSX_RAM_BYTES) {
        throw new Error(
            `the RAM anchor at 0x${(anchor.ramAddress >>> 0).toString(16)} is outside the PlayStation's 2 MB RAM`,
        );
    }
    return { needle: anchor.code, ramOffset, romOffset: anchor.romOffset };
}

/** Code the PSX BIOS copies into RAM: entry code first, 4 KB later second, plugin anchor third. */
export function psxBootAnchors(disc: PsxDisc): RamAnchor[] {
    const loadOff = (disc.loadAddress & KSEG_MASK) >>> 0;
    const anchors: RamAnchor[] = [
        { needle: disc.bootCode, ramOffset: loadOff, romOffset: PSX_EXE_HEADER_BYTES },
    ];
    if (disc.laterCode && loadOff + 0x1000 + SIGNATURE_BYTES <= PSX_RAM_BYTES) {
        anchors.push({
            needle: disc.laterCode,
            ramOffset: loadOff + 0x1000,
            romOffset: LATER_EXE_OFFSET,
        });
    }
    if (disc.ramAnchor) anchors.push(pluginAnchor(disc.ramAnchor));
    return anchors;
}

function hasPsxExeMagicAt(mem: ProcessMemory, address: bigint): boolean {
    const head = mem.read(address, PSX_EXE_MAGIC_BYTES.length);
    return head !== null && PSX_EXE_MAGIC_BYTES.every((b, i) => head[i] === b);
}

/* Rejects a cached copy of the PS-X EXE file (or raw 2352-byte CD sector buffer) in emulator
 * memory, where "PS-X EXE" sits `romOffset` bytes (or `sectors * 2352 + rem` bytes) before the
 * matched code. */
function isLivePsxRam(
    mem: ProcessMemory,
    base: bigint,
    hit: { at: bigint; romOffset: number },
    region: MemoryRegion,
): boolean {
    if (base < region.start || base + BigInt(PSX_RAM_BYTES) > region.end) return false;
    if (hasPsxExeMagicAt(mem, hit.at - BigInt(hit.romOffset))) return false;
    const rawOffset =
        Math.floor(hit.romOffset / PSX_ISO_SECTOR_BYTES) * PSX_RAW_SECTOR_BYTES +
        (hit.romOffset % PSX_ISO_SECTOR_BYTES);
    if (rawOffset !== hit.romOffset && hasPsxExeMagicAt(mem, hit.at - BigInt(rawOffset))) {
        return false;
    }
    return true;
}

/** Regions big enough to hold the PlayStation's 2 MB main RAM. */
export const psxSearchableRegions = (mem: ProcessMemory): MemoryRegion[] =>
    mem.regions().filter(r => r.end - r.start >= BigInt(PSX_RAM_BYTES));

function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number): number {
    return Buffer.from(haystack.buffer, haystack.byteOffset, haystack.byteLength).indexOf(
        needle,
        from,
    );
}

function psxCodeHits(mem: ProcessMemory, region: MemoryRegion, needle: Uint8Array): BootCodeHit[] {
    const hits: BootCodeHit[] = [];
    const { start, end } = region;
    for (let at = start; at < end; at += BigInt(SCAN_CHUNK_BYTES)) {
        const span = BigInt(SCAN_CHUNK_BYTES + SIGNATURE_BYTES);
        const chunk = mem.read(at, Number(end - at < span ? end - at : span));
        if (!chunk) throw new Error(`could not read the emulator's memory at 0x${at.toString(16)}`);
        for (
            let i = indexOf(chunk, needle, 0);
            i >= 0 && i < SCAN_CHUNK_BYTES;
            i = indexOf(chunk, needle, i + 4)
        ) {
            if ((at + BigInt(i)) % 4n === 0n) hits.push({ at: at + BigInt(i), region });
        }
    }
    return hits;
}

/**
 * Distinct live PSX RAM candidate bases from `hits`. Virtual aliases mapped `rw-s` from the same
 * kernel `dev:inode` and backing offset (e.g. Beetle PSX and PCSX-ReARMed's four 2 MB hardware
 * RAM mirrors of one `lightrec_memfd`) are collapsed to the first mapping.
 */
export function livePsxRamBases(
    mem: ProcessMemory,
    hits: readonly BootCodeHit[],
    anchor: Pick<RamAnchor, 'ramOffset' | 'romOffset'>,
): bigint[] {
    const live: bigint[] = [];
    const seenBases = new Set<bigint>();
    const seenShared = new Set<string>();
    for (const { at, region } of hits) {
        const base = at - BigInt(anchor.ramOffset);
        if (seenBases.has(base)) continue;
        if (!isLivePsxRam(mem, base, { at, romOffset: anchor.romOffset }, region)) continue;
        if (region.shared) {
            const backingOffset = region.shared.fileOffset + (base - region.start);
            const aliasKey = `${region.shared.id}:${backingOffset.toString(16)}`;
            if (seenShared.has(aliasKey)) continue;
            seenShared.add(aliasKey);
        }
        seenBases.add(base);
        live.push(base);
    }
    return live;
}

/** As `livePsxRamBases`, requiring a single unambiguous RAM base. */
export function psxRamFromHits(
    mem: ProcessMemory,
    hits: readonly BootCodeHit[],
    anchor: Pick<RamAnchor, 'ramOffset' | 'romOffset'>,
): bigint | null {
    const live = livePsxRamBases(mem, hits, anchor);
    if (live.length > 1) {
        throw new Error(`the game's RAM is in ${live.length} places in the emulator's memory`);
    }
    return live[0] ?? null;
}

/** Synchronously locates PSX 2 MB main RAM in `mem`. */
export function findPsxRam(mem: ProcessMemory, disc: PsxDisc): bigint | null {
    for (const anchor of psxBootAnchors(disc)) {
        const hits = psxSearchableRegions(mem).flatMap(r => psxCodeHits(mem, r, anchor.needle));
        const ram = psxRamFromHits(mem, hits, anchor);
        if (ram !== null) return ram;
    }
    return null;
}

/**
 * The PlayStation's 2 MB main RAM as a plugin reads it: guest addresses in KSEG0 (0x80000000) or
 * KSEG1 (0xA0000000), bytes in the R3000A's native little-endian order.
 */
export class PsxMemory implements ConsoleMemory {
    readonly byteOrder = 'little';
    readonly buildId: string;
    readonly commandLine: readonly string[];
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        private readonly ramBase: bigint,
        disc: PsxDisc,
        commandLine: readonly string[],
    ) {
        this.buildId = psxBuildId(disc);
        this.commandLine = commandLine;
    }

    private physical(address: bigint, byteLength: number): number | null {
        const a = address >= SIGN_EXTENDED ? address - SIGN_EXTENDED : address;
        const segment = a & ~BigInt(KSEG_MASK);
        if (segment !== KSEG0 && segment !== KSEG1) return null;
        const phys = Number(a & BigInt(KSEG_MASK));
        return byteLength >= 0 && phys + byteLength <= PSX_RAM_BYTES ? phys : null;
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        return this.physical(address, byteLength) !== null;
    }

    read(address: bigint, byteLength: number): Bytes | null {
        const phys = this.physical(address, byteLength);
        if (phys === null) return null;
        const bytes = this.mem.read(this.ramBase + BigInt(phys), byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* Emulated PSX RAM is allocated once at boot and does not move. */
    }
}
