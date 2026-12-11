import { Bytes } from '@gameslate/sdk';
import type { GameMemory, N64RamAnchor } from '@gameslate/sdk/plugin';
import {
    crc32,
    SIGNATURE_BYTES,
    type BootCodeHit,
    type MemoryRegion,
    type ProcessMemory,
    type RamAnchor,
} from './n64.js';

/*
 * Reading an emulated PlayStation (PSX) console's 2 MB main RAM from inside the emulator's
 * process, so a plugin reads guest addresses (0x80000000…) the same way whichever emulator runs
 * the game (Beetle PSX / mednafen_psx_hw, SwanStation / DuckStation, PCSX-ReARMed).
 *
 * Finding it: `SYSTEM.CNF` on the disc's ISO 9660 file system names the boot PS-X EXE, whose
 * 0x800-byte header gives its KSEG0 load address (usually 0x80010000). The R3000A is
 * little-endian, so x86-64 emulators hold RAM in native byte order without word swapping.
 * Fastmem emulators map the console's four 2 MB hardware RAM mirrors (`0x000000..0x7fffff`) from
 * one shared `memfd`/`/dev/shm` inode (`rw-s`); `livePsxRamBases` collapses aliases of the same
 * kernel backing offset into one base while keeping independent copies distinct.
 */

export const PSX_RAM_BYTES = 2 * 1024 * 1024;
export const PSX_ISO_SECTOR_BYTES = 2048;
export const PSX_RAW_SECTOR_BYTES = 2352;
const MODE2_FORM1_DATA_OFFSET = 24;
const MODE1_DATA_OFFSET = 16;
const PVD_LBA = 16;
const PVD_MAGIC = '\x01CD001';
const PSX_EXE_MAGIC_BYTES = [0x50, 0x53, 0x2d, 0x58, 0x20, 0x45, 0x58, 0x45]; // "PS-X EXE"
export const PSX_EXE_HEADER_BYTES = 0x800;
const LATER_EXE_OFFSET = 0x1800;
const MAX_PSX_EXE_BYTES = 4 * 1024 * 1024;
const KSEG_MASK = 0x1fffffff;
const KSEG0 = 0x80000000n;
const KSEG1 = 0xa0000000n;
const SIGN_EXTENDED = 0xffffffff00000000n;
const SCAN_CHUNK_BYTES = 16 * 1024 * 1024;

export interface PsxDisc {
    /** canonical disc serial from SYSTEM.CNF's BOOT path, e.g. "SLUS-01041" */
    serial: string;
    /** IEEE CRC-32 of the full boot PS-X EXE file, pinning revisions that share a serial */
    exeCrc32: number;
    /** ISO 9660 Primary Volume Descriptor volume id, trimmed */
    volumeId: string;
    /** path inside the ISO 9660 tree to the boot PS-X EXE */
    bootPath: string;
    /** KSEG0 destination address from the PS-X EXE header (+0x18), e.g. 0x80010000 */
    loadAddress: number;
    /** first 64 bytes of code at PS-X EXE +0x800, landing at loadAddress */
    bootCode: Uint8Array;
    /** 64 bytes 4 KB further into the executable (+0x1800), when textSize >= 0x1040 */
    laterCode?: Uint8Array;
    /** code its plugin says stays in RAM (`romOffset` within the PS-X EXE file) */
    ramAnchor?: N64RamAnchor & { code: Uint8Array };
}

/** A PSX build id: `<SERIAL>.<8-hex-exe-crc32>` (e.g. `SLUS-01041.a1b2c3d4`). */
export const psxBuildId = (disc: Pick<PsxDisc, 'serial' | 'exeCrc32'>): string =>
    `${disc.serial}.${(disc.exeCrc32 >>> 0).toString(16).padStart(8, '0')}`;

/** Canonical disc serial from a `SYSTEM.CNF` BOOT path (`cdrom:\SLUS_010.41;1` -> `SLUS-01041`). */
export function bootPathToSerial(bootPath: string): string {
    const clean = bootPath.trim().replace(/;.*$/, '');
    const base = clean.split(/[\\/]/).pop() ?? clean;
    const m = /^([A-Za-z]{4})[_-]?(\d{3})\.?(\d{2})$/.exec(base);
    if (m?.[1] && m[2] && m[3]) return `${m[1].toUpperCase()}-${m[2]}${m[3]}`;
    return base.replace(/[^A-Za-z0-9._-]/g, '-');
}

/** Parses the `BOOT = cdrom:\...` path out of `SYSTEM.CNF` text; null when absent. */
export function parseSystemCnfBoot(text: string): string | null {
    const m = /(?:^|\r|\n)\s*BOOT\s*=\s*cdrom\d*:\s*[\\/]*([^\r\n;]+)/i.exec(text);
    return m?.[1]?.trim() ?? null;
}

/** Random-access byte slice reader over a disc file on disk (or an in-memory fake in tests). */
export type ReadDiscSlice = (offset: number, length: number) => Uint8Array | null;

interface SectorGeometry {
    stride: number;
    dataOffset: number;
}

const GEOMETRIES: readonly SectorGeometry[] = [
    { stride: PSX_RAW_SECTOR_BYTES, dataOffset: MODE2_FORM1_DATA_OFFSET },
    { stride: PSX_RAW_SECTOR_BYTES, dataOffset: MODE1_DATA_OFFSET },
    { stride: PSX_ISO_SECTOR_BYTES, dataOffset: 0 },
];

function detectDiscGeometry(readSlice: ReadDiscSlice): SectorGeometry | null {
    for (const geom of GEOMETRIES) {
        const magic = readSlice(PVD_LBA * geom.stride + geom.dataOffset, 6);
        if (magic && String.fromCharCode(...magic) === PVD_MAGIC) return geom;
    }
    return null;
}

function readIsoSectors(
    readSlice: ReadDiscSlice,
    geom: SectorGeometry,
    lba: number,
    byteLength: number,
): Uint8Array | null {
    if (byteLength <= 0 || lba < 0) return null;
    if (geom.stride === PSX_ISO_SECTOR_BYTES && geom.dataOffset === 0) {
        return readSlice(lba * PSX_ISO_SECTOR_BYTES, byteLength);
    }
    const sectors = Math.ceil(byteLength / PSX_ISO_SECTOR_BYTES);
    const raw = readSlice(lba * geom.stride, sectors * geom.stride);
    if (!raw || raw.length < sectors * geom.stride) return null;
    const out = new Uint8Array(byteLength);
    let written = 0;
    for (let s = 0; s < sectors && written < byteLength; s++) {
        const start = s * geom.stride + geom.dataOffset;
        const take = Math.min(PSX_ISO_SECTOR_BYTES, byteLength - written);
        out.set(raw.subarray(start, start + take), written);
        written += take;
    }
    return out;
}

interface IsoEntry {
    name: string;
    lba: number;
    size: number;
    isDirectory: boolean;
}

function parseIsoDirectory(bytes: Uint8Array): IsoEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries: IsoEntry[] = [];
    let off = 0;
    while (off < bytes.length) {
        const len = bytes[off] ?? 0;
        if (len === 0) {
            off = (Math.floor(off / PSX_ISO_SECTOR_BYTES) + 1) * PSX_ISO_SECTOR_BYTES;
            continue;
        }
        if (len < 34 || off + len > bytes.length) break;
        const nameLen = bytes[off + 32] ?? 0;
        if (33 + nameLen > len) break;
        const rawName = new Bytes(bytes).toString('ascii', off + 33, off + 33 + nameLen);
        if (rawName !== '\x00' && rawName !== '\x01') {
            entries.push({
                name: rawName.replace(/;\d+$/, ''),
                lba: view.getUint32(off + 2, true),
                size: view.getUint32(off + 10, true),
                isDirectory: ((bytes[off + 25] ?? 0) & 0x02) !== 0,
            });
        }
        off += len;
    }
    return entries;
}

function findIsoFile(
    readIso: (lba: number, size: number) => Uint8Array | null,
    rootLba: number,
    rootSize: number,
    filePath: string,
): IsoEntry | null {
    const parts = filePath
        .replace(/;.*$/, '')
        .split(/[\\/]/)
        .filter(p => p.length > 0);
    if (parts.length === 0) return null;
    let dirLba = rootLba;
    let dirSize = rootSize;
    for (let i = 0; i < parts.length; i++) {
        const dirBytes = readIso(dirLba, dirSize);
        if (!dirBytes) return null;
        const want = (parts[i] ?? '').toUpperCase();
        const hit = parseIsoDirectory(dirBytes).find(e => e.name.toUpperCase() === want);
        if (!hit) return null;
        if (i === parts.length - 1) return hit;
        if (!hit.isDirectory) return null;
        dirLba = hit.lba;
        dirSize = hit.size;
    }
    return null;
}

function readPvdRoot(
    readIso: (lba: number, size: number) => Uint8Array | null,
): { volumeId: string; rootLba: number; rootSize: number } | null {
    const pvd = readIso(PVD_LBA, PSX_ISO_SECTOR_BYTES);
    if (!pvd) return null;
    const pvdView = new DataView(pvd.buffer, pvd.byteOffset, pvd.byteLength);
    const rootLba = pvdView.getUint32(156 + 2, true);
    const rootSize = pvdView.getUint32(156 + 10, true);
    if (rootLba === 0 || rootSize === 0 || rootSize > 256 * 1024) return null;
    return { volumeId: new Bytes(pvd).toString('ascii', 40, 72).trim(), rootLba, rootSize };
}

function readBootPathFromIso(
    readIso: (lba: number, size: number) => Uint8Array | null,
    rootLba: number,
    rootSize: number,
): string | null {
    const sysEntry = findIsoFile(readIso, rootLba, rootSize, 'SYSTEM.CNF');
    if (!sysEntry || sysEntry.size === 0 || sysEntry.size > 16384) return null;
    const sysBytes = readIso(sysEntry.lba, sysEntry.size);
    return sysBytes ? parseSystemCnfBoot(new Bytes(sysBytes).toString('ascii')) : null;
}

/** Reads the boot executable bytes of a PlayStation disc image; null when it isn't one. */
export function readPsxBootExe(
    readSlice: ReadDiscSlice,
): { serial: string; volumeId: string; bootPath: string; exe: Uint8Array } | null {
    const geom = detectDiscGeometry(readSlice);
    if (!geom) return null;
    const readIso = (lba: number, size: number) => readIsoSectors(readSlice, geom, lba, size);
    const root = readPvdRoot(readIso);
    if (!root) return null;
    const bootPath = readBootPathFromIso(readIso, root.rootLba, root.rootSize);
    if (!bootPath) return null;
    const exeEntry = findIsoFile(readIso, root.rootLba, root.rootSize, bootPath);
    if (!exeEntry || exeEntry.size < PSX_EXE_HEADER_BYTES + SIGNATURE_BYTES) return null;
    if (exeEntry.size > MAX_PSX_EXE_BYTES) return null;
    const exe = readIso(exeEntry.lba, exeEntry.size);
    if (!exe || !PSX_EXE_MAGIC_BYTES.every((b, i) => exe[i] === b)) return null;
    return { serial: bootPathToSerial(bootPath), volumeId: root.volumeId, bootPath, exe };
}

/** Identifies a PlayStation disc and extracts its boot RAM anchors; null for a non-PSX image. */
export function readPsxDisc(readSlice: ReadDiscSlice): PsxDisc | null {
    const found = readPsxBootExe(readSlice);
    if (!found) return null;
    const { serial, volumeId, bootPath, exe } = found;
    const view = new DataView(exe.buffer, exe.byteOffset, exe.byteLength);
    const loadAddress = view.getUint32(0x18, true);
    const textSize = view.getUint32(0x1c, true);
    if ((loadAddress & KSEG_MASK) + SIGNATURE_BYTES > PSX_RAM_BYTES) return null;
    return {
        serial,
        exeCrc32: crc32(exe),
        volumeId,
        bootPath,
        loadAddress,
        bootCode: exe.slice(PSX_EXE_HEADER_BYTES, PSX_EXE_HEADER_BYTES + SIGNATURE_BYTES),
        ...(textSize >= 0x1000 + SIGNATURE_BYTES && exe.length >= LATER_EXE_OFFSET + SIGNATURE_BYTES
            ? { laterCode: exe.slice(LATER_EXE_OFFSET, LATER_EXE_OFFSET + SIGNATURE_BYTES) }
            : {}),
    };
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
    if (disc.ramAnchor) {
        anchors.push({
            needle: disc.ramAnchor.code,
            ramOffset: (disc.ramAnchor.ramAddress & KSEG_MASK) >>> 0,
            romOffset: disc.ramAnchor.romOffset,
        });
    }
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
        if (region.sharedId !== undefined) {
            const backingOffset = (region.fileOffset ?? 0n) + (base - region.start);
            const aliasKey = `${region.sharedId}:${backingOffset.toString(16)}`;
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
export class PsxMemory implements GameMemory {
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
