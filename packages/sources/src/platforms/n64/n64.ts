import { Bytes } from '@mabelguide/sdk';
import type { N64RamAnchor } from '@mabelguide/sdk/plugin';
import { codeHits, distinctBases, oneBase, regionsAtLeast } from '../common/code-search.js';
import {
    SIGNATURE_BYTES,
    type BootCodeHit,
    type ConsoleMemory,
    type ProcessMemory,
    type RamAnchor,
} from '../common/console-memory.js';
import { crc32 } from '../common/crc32.js';

/*
 * Reading an emulated Nintendo 64's RAM (RDRAM) from inside the emulator's process, so a plugin
 * reads guest addresses (0x80000000…) the same way whichever emulator runs the game.
 *
 * Finding it: the console's boot code copies the game's first megabyte of code from ROM offset
 * 0x1000 to the entry point named in the ROM header (n64brew: "ROM header", "IPL3"). Those bytes
 * are the game's own, so searching the emulator's memory for them pins RDRAM exactly, with no
 * per-emulator offsets. Emulators on x86 keep RDRAM as host-order (little-endian) 32-bit words,
 * so the search, and every read, swaps each word back to the console's big-endian order.
 */

/* ROM image byte orders, by the header's first word as read big-endian */
const Z64_MAGIC = 0x80371240; // big-endian (native)
const V64_MAGIC = 0x37804012; // 16-bit byte-swapped
const N64_MAGIC = 0x40123780; // 32-bit little-endian
const HEADER_ENTRY_POINT = 0x08;
const HEADER_GAME_CODE = 0x3b;
const HEADER_VERSION = 0x3f;
const BOOT_CODE_OFFSET = 0x1000;
/* A second anchor 4 KB further in: some games draw over their entry code once running (Majora's
 * Mask's low framebuffer ends at 0x80080060, over its entry point at 0x80080000), while the
 * boot segment after it stays resident. */
const LATER_CODE_OFFSET = 0x2000;
/** How much of a ROM file the anchors need. */
export const ROM_HEAD_BYTES = LATER_CODE_OFFSET + SIGNATURE_BYTES;
const KSEG_MASK = 0x1fffffff;
const KSEG0 = 0x80000000n;
const KSEG1 = 0xa0000000n;
/* 64-bit code sign-extends KSEG addresses: 0xFFFFFFFF80000000 */
const SIGN_EXTENDED = 0xffffffff00000000n;
/* 4 MB without the Expansion Pak, 8 MB with it */
export const RDRAM_BYTES = 8 * 1024 * 1024;

export interface N64Rom {
    /** e.g. "CZLE": category, game, region */
    gameCode: string;
    version: number;
    /** the entry point the header names */
    entryPoint: number;
    /** where the boot code really copies the game's code (a KSEG0 address): the entry point, less
     * what the cartridge's boot chip moves it by (ipl3LoadOffset) */
    loadAddress: number;
    /** the first bytes of the game's code, big-endian, as they land at the entry point */
    bootCode: Uint8Array;
    /** code 4 KB further in, landing at entry point + 0x1000 (absent from a short image) */
    laterCode?: Uint8Array;
    /** code its plugin says stays in RAM at a fixed address, for a game that draws over both of
     * the above (BuildSupport.ramAnchor; read from the ROM file by withRamAnchor) */
    ramAnchor?: N64RamAnchor & { code: Uint8Array };
}

/** n64BuildId's form: four characters of the header's code, then the version. */
export const N64_BUILD_ID = /^[A-Z0-9]{4}\.\d{1,3}$/;

/** A game's build id: its header's code and version (e.g. CZLE.2 for Ocarina of Time US 1.2). */
export const n64BuildId = (rom: Pick<N64Rom, 'gameCode' | 'version'>): string =>
    `${rom.gameCode}.${rom.version}`;

const BIG_ENDIAN_ORDER: readonly number[] = [0, 1, 2, 3];

/** Where each byte of a 4-byte word of the dump comes from in big-endian order, told by the
 * dump's first word (.z64 native, .v64 16-bit swapped, .n64 32-bit little-endian); null if it
 * isn't a ROM. */
export function romWordOrder(image: Uint8Array): readonly number[] | null {
    if (image.length < 4) return null;
    const magic =
        (((image[0] ?? 0) << 24) |
            ((image[1] ?? 0) << 16) |
            ((image[2] ?? 0) << 8) |
            (image[3] ?? 0)) >>>
        0;
    if (magic === Z64_MAGIC) return BIG_ENDIAN_ORDER;
    if (magic === V64_MAGIC) return [1, 0, 3, 2];
    if (magic === N64_MAGIC) return [3, 2, 1, 0];
    return null;
}

/** Whole 4-byte words of a dump put in big-endian order (`order` from romWordOrder). */
export function wordsToBigEndian(words: Uint8Array, order: readonly number[]): Uint8Array {
    if (order === BIG_ENDIAN_ORDER) return words;
    const out = new Uint8Array(words.length);
    for (let i = 0; i < out.length; i += 4) {
        for (let k = 0; k < 4; k++) out[i + k] = words[i + (order[k] ?? 0)] ?? 0;
    }
    return out;
}

/** A ROM image in big-endian order, whatever order it was dumped in; null if it isn't one. */
export function toBigEndianRom(image: Uint8Array): Uint8Array | null {
    const order = romWordOrder(image);
    if (!order) return null;
    return wordsToBigEndian(image.subarray(0, image.length - (image.length % 4)), order);
}

const IPL3_START = 0x40;
/* CIC-6103 and 6106 games' boot code (IPL3) copies the game 1 MB or 2 MB below the header's
 * entry point (n64brew, "IPL3"); the chip is told apart by the CRC32 of the boot code. Paper Mario
 * and Banjo-Kazooie are 6103: their headers say 0x80125C00 and 0x80100400, their code runs at
 * 0x80025C00 and 0x80000400. */
const IPL3_LOAD_OFFSETS = new Map([
    [0x0b050ee0, 0x100000], // CIC-6103
    [0xacc8580a, 0x200000], // CIC-6106
]);

/** How far below the header's entry point a boot chip loads the game, by its boot code's CRC32. */
export const ipl3LoadOffset = (bootCrc: number): number => IPL3_LOAD_OFFSETS.get(bootCrc) ?? 0;

/** The header facts and boot code that locate and identify a game; null for a non-ROM. */
export function readN64Rom(image: Uint8Array): N64Rom | null {
    const rom = toBigEndianRom(image);
    if (!rom || rom.length < BOOT_CODE_OFFSET + SIGNATURE_BYTES) return null;
    const view = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);
    return {
        gameCode: String.fromCharCode(...rom.subarray(HEADER_GAME_CODE, HEADER_GAME_CODE + 4)),
        version: rom[HEADER_VERSION] ?? 0,
        entryPoint: view.getUint32(HEADER_ENTRY_POINT),
        loadAddress:
            (view.getUint32(HEADER_ENTRY_POINT) -
                ipl3LoadOffset(crc32(rom.subarray(IPL3_START, BOOT_CODE_OFFSET)))) >>>
            0,
        bootCode: rom.slice(BOOT_CODE_OFFSET, BOOT_CODE_OFFSET + SIGNATURE_BYTES),
        ...(rom.length >= ROM_HEAD_BYTES
            ? { laterCode: rom.slice(LATER_CODE_OFFSET, LATER_CODE_OFFSET + SIGNATURE_BYTES) }
            : {}),
    };
}

/** Code the game copies into RAM: the entry code first, then the later code, then any its
 * plugin names. */
export function bootAnchors(rom: N64Rom): RamAnchor[] {
    const entry = (rom.loadAddress & KSEG_MASK) >>> 0;
    const anchors = [
        { needle: swapWords(rom.bootCode), ramOffset: entry, romOffset: BOOT_CODE_OFFSET },
    ];
    if (rom.laterCode)
        anchors.push({
            needle: swapWords(rom.laterCode),
            ramOffset: entry + LATER_CODE_OFFSET - BOOT_CODE_OFFSET,
            romOffset: LATER_CODE_OFFSET,
        });
    if (rom.ramAnchor)
        anchors.push({
            needle: swapWords(rom.ramAnchor.code),
            ramOffset: (rom.ramAnchor.ramAddress & KSEG_MASK) >>> 0,
            romOffset: rom.ramAnchor.romOffset,
        });
    return anchors;
}

/** Big-endian bytes as the emulator stores them (each 32-bit word reversed); length a multiple of 4. */
export function swapWords(bytes: Uint8Array): Uint8Array {
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i + 3 < bytes.length; i += 4) {
        out[i] = bytes[i + 3] ?? 0;
        out[i + 1] = bytes[i + 2] ?? 0;
        out[i + 2] = bytes[i + 1] ?? 0;
        out[i + 3] = bytes[i] ?? 0;
    }
    return out;
}

/* osMemSize, which the boot code sets (n64brew: "Memory map"): 4 MB, or 8 MB with an Expansion Pak */
const OS_MEM_SIZE_PHYS = 0x318;
const RAM_SIZES = new Set([4 * 1024 * 1024, RDRAM_BYTES]);

/* a ROM's first word (its PI settings) in each byte order an emulator may hold it in */
const ROM_HEADER_WORDS = [
    [0x80, 0x37, 0x12, 0x40],
    [0x40, 0x12, 0x37, 0x80],
    [0x37, 0x80, 0x40, 0x12],
];
const MIN_RAM_BYTES = 4 * 1024 * 1024;

/**
 * Whether a boot-code hit is live RAM rather than the emulator's own copy of the ROM. The boot
 * code's osMemSize reads 4 or 8 MB in most games, and that much RAM must fit in the region. Some
 * games clear it (Paper Mario's low memory reads zeros): then the hit is RAM unless the ROM's
 * header sits where a copy of the ROM would have it, `romOffset` before the code, and 4 MB fits.
 */
function isLiveRam(
    mem: ProcessMemory,
    base: bigint,
    hit: { at: bigint; romOffset: number },
    regionEnd: bigint,
): boolean {
    /* The emulator's copy of the cartridge has the ROM header in front of the code. Checked first:
     * in Yoshi's Story's cartridge the osMemSize spot happens to read as a RAM size. */
    const header = mem.read(hit.at - BigInt(hit.romOffset), 4);
    if (header && ROM_HEADER_WORDS.some(w => w.every((b, i) => header[i] === b))) return false;
    const word = mem.read(base + BigInt(OS_MEM_SIZE_PHYS), 4);
    if (!word) return false;
    const size = new DataView(swapWords(word).buffer).getUint32(0);
    if (RAM_SIZES.has(size)) return base + BigInt(size) <= regionEnd;
    return base + BigInt(MIN_RAM_BYTES) <= regionEnd;
}

/** Regions big enough to hold the console's RAM. */
export const searchableRegions = (mem: ProcessMemory) => regionsAtLeast(mem, RDRAM_BYTES / 2);

/**
 * Where RDRAM may start, judged from where the game's code was found: the copy sits entryOffset
 * into RDRAM, and only copies that look like live RAM count. Empty when none does (not booted
 * yet, or another game); more than one when the emulator keeps a shadow copy as well
 * (LiveCopyPicker tells them apart).
 */
export function liveRdramBases(
    mem: ProcessMemory,
    hits: readonly BootCodeHit[],
    anchor: Pick<RamAnchor, 'ramOffset' | 'romOffset'>,
): bigint[] {
    return distinctBases(
        hits
            .map(({ at, region }) => ({ at, region, base: at - BigInt(anchor.ramOffset) }))
            .filter(
                ({ at, region, base }) =>
                    base >= region.start &&
                    isLiveRam(mem, base, { at, romOffset: anchor.romOffset }, region.end),
            )
            /* each mapping is its own, as the N64's search always had it: collapsing `rw-s`
             * aliases into one RAM (as the PlayStation's mirrors need) would change which copies
             * it weighs, a change for its own commit with the N64 checks (docs/platforms.md) */
            .map(({ base, region }) => ({
                base,
                region: { start: region.start, end: region.end },
            })),
    );
}

/** As liveRdramBases, but one place only: throws when live RAM shows up in more than one. */
export function rdramFromHits(
    mem: ProcessMemory,
    hits: readonly BootCodeHit[],
    anchor: Pick<RamAnchor, 'ramOffset' | 'romOffset'>,
): bigint | null {
    return oneBase(liveRdramBases(mem, hits, anchor));
}

/** Where RDRAM starts in the emulator's address space, searched synchronously (rdramFromHits). */
export function findRdram(mem: ProcessMemory, rom: N64Rom): bigint | null {
    for (const anchor of bootAnchors(rom)) {
        const hits = searchableRegions(mem).flatMap(r => codeHits(mem, r, anchor.needle));
        const rdram = rdramFromHits(mem, hits, anchor);
        if (rdram !== null) return rdram;
    }
    return null;
}

/**
 * The console's memory as a plugin reads it: guest addresses (KSEG0 0x80000000 or KSEG1
 * 0xA0000000), bytes in the console's big-endian order.
 */
export class N64Memory implements ConsoleMemory {
    readonly byteOrder = 'big';
    readonly buildId: string;
    readonly commandLine: readonly string[];
    readonly moduleBase = 0n;

    constructor(
        private readonly mem: ProcessMemory,
        private readonly rdram: bigint,
        rom: N64Rom,
        commandLine: readonly string[],
    ) {
        this.buildId = n64BuildId(rom);
        this.commandLine = commandLine;
    }

    /** RDRAM's offset for a KSEG0 / KSEG1 address (or its sign-extended 64-bit form), else null:
     * a null or wild pointer must not read RAM byte 0. */
    private physical(address: bigint, byteLength: number): number | null {
        const a = address >= SIGN_EXTENDED ? address - SIGN_EXTENDED : address;
        const segment = a & ~BigInt(KSEG_MASK);
        if (segment !== KSEG0 && segment !== KSEG1) return null;
        const phys = Number(a & BigInt(KSEG_MASK));
        return byteLength >= 0 && phys + byteLength <= RDRAM_BYTES ? phys : null;
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        return this.physical(address, byteLength) !== null;
    }

    read(address: bigint, byteLength: number): Bytes | null {
        const phys = this.physical(address, byteLength);
        if (phys === null) return null;
        const first = phys & ~3;
        const last = (phys + byteLength + 3) & ~3;
        const words = this.mem.read(this.rdram + BigInt(first), last - first);
        if (!words) return null;
        const be = swapWords(words);
        return new Bytes(be.subarray(phys - first, phys - first + byteLength));
    }

    /* N64 games have no symbol table the emulator could show us. */
    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* RDRAM is allocated once when the emulator starts; it never moves */
    }
}
