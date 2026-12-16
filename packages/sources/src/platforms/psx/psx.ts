import { Bytes } from '@gameslate/sdk';
import { codeHits, distinctBases, oneBase, regionsAtLeast } from '../common/code-search.js';
import {
    isDistinctive,
    SIGNATURE_BYTES,
    type BootCodeHit,
    type ConsoleMemory,
    type MemoryRegion,
    type ProcessMemory,
    type RamAnchor,
} from '../common/console-memory.js';
import {
    KSEG_MASK,
    LATER_EXE_OFFSET,
    MODE1_DATA_OFFSET,
    MODE2_FORM1_DATA_OFFSET,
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
 * kernel backing offset into one base while keeping independent copies distinct (distinctBases).
 */

const KSEG0 = 0x80000000n;
const KSEG1 = 0xa0000000n;
const SIGN_EXTENDED = 0xffffffff00000000n;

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
    if (!isDistinctive(anchor.code)) {
        throw new Error(
            `the RAM anchor at 0x${anchor.romOffset.toString(16)} in the boot EXE is one word repeated, which can't say where RAM is`,
        );
    }
    return { needle: anchor.code, ramOffset, romOffset: anchor.romOffset };
}

/**
 * Code the PSX BIOS copies into RAM: entry code first, 4 KB later second, plugin anchor third.
 * Disc code that is one word repeated (zeroed padding) is left out: it is everywhere.
 */
export function psxBootAnchors(disc: PsxDisc): RamAnchor[] {
    const loadOff = (disc.loadAddress & KSEG_MASK) >>> 0;
    const anchors: RamAnchor[] = isDistinctive(disc.bootCode)
        ? [{ needle: disc.bootCode, ramOffset: loadOff, romOffset: PSX_EXE_HEADER_BYTES }]
        : [];
    if (
        disc.laterCode &&
        isDistinctive(disc.laterCode) &&
        loadOff + 0x1000 + SIGNATURE_BYTES <= PSX_RAM_BYTES
    ) {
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

/* The 12 bytes that open every raw CD sector; the CD controller strips them, so RAM never holds
 * them. */
const CD_SECTOR_SYNC = [0x00, ...new Array<number>(10).fill(0xff), 0x00];

function hasCdSyncAt(mem: ProcessMemory, address: bigint): boolean {
    const bytes = mem.read(address, CD_SECTOR_SYNC.length);
    return bytes !== null && CD_SECTOR_SYNC.every((b, i) => bytes[i] === b);
}

/* Whether the code at `hit` sits in raw CD sectors: its own sector, or the next one, opens with
 * the sync. mednafen_psx_hw holds Vagrant Story's boot code that way in a heap sector buffer
 * 1.5 s after launch, before the BIOS has loaded it, with the header sector already gone, so the
 * header checks below pass it (2026-12-12). */
function inRawCdSectors(mem: ProcessMemory, hit: { at: bigint; romOffset: number }): boolean {
    const dataStart = hit.at - BigInt(hit.romOffset % PSX_ISO_SECTOR_BYTES);
    return [MODE2_FORM1_DATA_OFFSET, MODE1_DATA_OFFSET].some(header => {
        const sectorStart = dataStart - BigInt(header);
        return (
            hasCdSyncAt(mem, sectorStart) ||
            hasCdSyncAt(mem, sectorStart + BigInt(PSX_RAW_SECTOR_BYTES))
        );
    });
}

/* The BIOS kernel's exception vector at 0x80, which it installs before it runs a game:
 * `lui k0, 0; addiu k0, k0, 0x0c80; jr k0; nop` (Nocash PSX-SPX, "BIOS Memory Map"). Found in RAM
 * under the real SCPH-5501 BIOS in Beetle PSX (from boot) and BizHawk's Nymashock (Vagrant Story at
 * frame 90060), and pcsx_rearmed's HLE BIOS writes the same. A game that installs its own handler
 * keeps the form, a jump through k0, so only that form is checked: `lui k0, hi` and `jr k0`. No copy
 * of the disc, raw or cooked, has a kernel 64 KB before the game's code. */
const EXCEPTION_VECTOR = 0x80;
const LUI_K0 = 0x3c1a;
const JR_K0 = 0x03400008;

function hasKernelVector(mem: ProcessMemory, base: bigint): boolean {
    const bytes = mem.read(base + BigInt(EXCEPTION_VECTOR), 12);
    if (!bytes) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return view.getUint16(2, true) === LUI_K0 && view.getUint32(8, true) === JR_K0;
}

/* Whether `base` is live PSX RAM: the console's 2 MB fit the region, a kernel is installed below
 * the game's code, and the code isn't a cached copy of the PS-X EXE file (its "PS-X EXE" header
 * `romOffset` bytes, or `sectors * 2352 + rem` bytes, before the match) or raw CD sectors. */
function isLivePsxRam(
    mem: ProcessMemory,
    base: bigint,
    hit: { at: bigint; romOffset: number },
    region: MemoryRegion,
): boolean {
    if (base < region.start || base + BigInt(PSX_RAM_BYTES) > region.end) return false;
    if (!hasKernelVector(mem, base)) return false;
    if (inRawCdSectors(mem, hit)) return false;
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
    regionsAtLeast(mem, PSX_RAM_BYTES);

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
    return distinctBases(
        hits
            .map(({ at, region }) => ({ at, region, base: at - BigInt(anchor.ramOffset) }))
            .filter(({ at, region, base }) =>
                isLivePsxRam(mem, base, { at, romOffset: anchor.romOffset }, region),
            ),
    );
}

/** As `livePsxRamBases`, requiring a single unambiguous RAM base. */
export function psxRamFromHits(
    mem: ProcessMemory,
    hits: readonly BootCodeHit[],
    anchor: Pick<RamAnchor, 'ramOffset' | 'romOffset'>,
): bigint | null {
    return oneBase(livePsxRamBases(mem, hits, anchor));
}

/** Synchronously locates PSX 2 MB main RAM in `mem`. */
export function findPsxRam(mem: ProcessMemory, disc: PsxDisc): bigint | null {
    for (const anchor of psxBootAnchors(disc)) {
        const hits = psxSearchableRegions(mem).flatMap(r => codeHits(mem, r, anchor.needle));
        const ram = psxRamFromHits(mem, hits, anchor);
        if (ram !== null) return ram;
    }
    return null;
}

/** A KSEG0 (0x80…) or KSEG1 (0xA0…) address as an offset into the 2 MB of main RAM
 * (`address & 0x1FFFFFFF`), or null when it isn't one or `byteLength` passes RAM's end. */
export function psxRamOffset(address: bigint, byteLength: number): number | null {
    const a = address >= SIGN_EXTENDED ? address - SIGN_EXTENDED : address;
    const segment = a & ~BigInt(KSEG_MASK);
    if (segment !== KSEG0 && segment !== KSEG1) return null;
    const phys = Number(a & BigInt(KSEG_MASK));
    return byteLength >= 0 && phys + byteLength <= PSX_RAM_BYTES ? phys : null;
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
        return psxRamOffset(address, byteLength);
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
