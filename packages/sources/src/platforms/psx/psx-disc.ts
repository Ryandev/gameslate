import { Bytes, guard } from '@mabelguide/sdk';
import type { N64RamAnchor } from '@mabelguide/sdk/plugin';
import { SIGNATURE_BYTES } from '../common/console-memory.js';
import { crc32 } from '../common/crc32.js';

/*
 * Identifying a PlayStation (PSX) disc image: `SYSTEM.CNF` on its ISO 9660 file system names the
 * boot PS-X EXE, whose 0x800-byte header gives its KSEG0 load address (usually 0x80010000). The
 * build id is the disc serial and the EXE's CRC-32. Raw 2352-byte sectors (Mode 2 Form 1 or
 * Mode 1) and 2048-byte `.iso` images are read alike.
 */

export const PSX_RAM_BYTES = 2 * 1024 * 1024;
export const PSX_ISO_SECTOR_BYTES = 2048;
export const PSX_RAW_SECTOR_BYTES = 2352;
export const MODE2_FORM1_DATA_OFFSET = 24;
export const MODE1_DATA_OFFSET = 16;
const PVD_LBA = 16;
const PVD_MAGIC = '\x01CD001';
export const PSX_EXE_MAGIC_BYTES = [
    0x50, 0x53, 0x2d, 0x58, 0x20, 0x45, 0x58, 0x45,
]; /* "PS-X EXE" */
export const PSX_EXE_HEADER_BYTES = 0x800;
export const LATER_EXE_OFFSET = 0x1800;
const MAX_PSX_EXE_BYTES = 4 * 1024 * 1024;
/* a folder of a few hundred entries is a few KB; more is not a folder. A folder's size is the
 * image's own word, so it is never the length of a read unchecked */
const MAX_DIRECTORY_BYTES = 256 * 1024;
/* a disc's tree is at most eight folders deep and holds a few hundred; more is a broken one */
const MAX_DIRECTORIES = 4096;
const XA_SOUND_TRACK = 0x40;
const PVD_VOLUME_SECTORS_AT = 80;
export const KSEG_MASK = 0x1fffffff;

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
    /** code its plugin says stays in RAM (`romOffset` is an offset into the boot PS-X EXE file) */
    ramAnchor?: N64RamAnchor & { code: Uint8Array };
}

/** psxBuildId's form: the serial (letters, a dash, digits), then eight lower-case hex digits. */
export const PSX_BUILD_ID = /^[A-Z0-9]+-[A-Z0-9]+\.[0-9a-f]{8}$/;

/** A PSX build id: `<SERIAL>.<8-hex-exe-crc32>` (e.g. `SLUS-01041.a1b2c3d4`). */
export const psxBuildId = (disc: Pick<PsxDisc, 'serial' | 'exeCrc32'>): string =>
    `${disc.serial}.${(disc.exeCrc32 >>> 0).toString(16).padStart(8, '0')}`;

/** Canonical disc serial from a `SYSTEM.CNF` BOOT path (`cdrom:\SLUS_010.41;1` -> `SLUS-01041`). */
export function bootPathToSerial(bootPath: string): string {
    const clean = bootPath.trim().replace(/;.*$/, '');
    const base = clean.split(/[\\/]/).pop() ?? clean;
    const m = /^([A-Za-z]{4})[_-]?(\d{3})\.?(\d{2})$/.exec(base);
    if (m?.[1] && m[2] && m[3]) return `${m[1].toUpperCase()}-${m[2]}${m[3]}`;
    const serial = base.replace(/[^A-Za-z0-9._-]/g, '-');
    guard(
        serial !== '',
        () => `a SYSTEM.CNF BOOT path with no file name (${JSON.stringify(bootPath)})`,
    );
    return serial;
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
    /** a name for a sound track, whose sectors lie outside the data track */
    isSound: boolean;
}

/* the CD-ROM XA record after the name: owner (4 bytes), attributes (big-endian), then "XA" */
function isSoundEntry(entry: Uint8Array, nameLength: number): boolean {
    const at = 33 + nameLength + ((nameLength + 1) % 2);
    const isXa = entry[at + 6] === 0x58 && entry[at + 7] === 0x41;
    return isXa && ((entry[at + 4] ?? 0) & XA_SOUND_TRACK) !== 0;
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
                isSound: isSoundEntry(bytes.subarray(off, off + len), nameLen),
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
        if (dirSize > MAX_DIRECTORY_BYTES) return null;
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
    if (rootLba === 0 || rootSize === 0 || rootSize > MAX_DIRECTORY_BYTES) return null;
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

/** How far a disc says it reaches, in sectors. */
export interface PsxDiscExtent {
    /** the size its volume descriptor states: the whole disc's, sound tracks included */
    volumeSectors: number;
    /** where the last of its files in the data track ends */
    filesEnd: number;
}

/** Reads how far a disc's volume and files reach; null when its folders can't all be read. */
export function readPsxDiscExtent(readSlice: ReadDiscSlice): PsxDiscExtent | null {
    const geom = detectDiscGeometry(readSlice);
    if (!geom) return null;
    const readIso = (lba: number, size: number) => readIsoSectors(readSlice, geom, lba, size);
    const pvd = readIso(PVD_LBA, PSX_ISO_SECTOR_BYTES);
    const root = readPvdRoot(readIso);
    if (!pvd || !root) return null;
    let filesEnd = 0;
    const folders = new Map([[root.rootLba, root.rootSize]]);
    /* a Map's walk takes in what is added on the way */
    for (const [lba, size] of folders) {
        if (size > MAX_DIRECTORY_BYTES || folders.size > MAX_DIRECTORIES) return null;
        const bytes = readIso(lba, size);
        if (!bytes) return null;
        for (const entry of parseIsoDirectory(bytes)) {
            if (entry.isDirectory) folders.set(entry.lba, entry.size);
            else if (!entry.isSound)
                filesEnd = Math.max(
                    filesEnd,
                    entry.lba + Math.ceil(entry.size / PSX_ISO_SECTOR_BYTES),
                );
        }
    }
    const view = new DataView(pvd.buffer, pvd.byteOffset, pvd.byteLength);
    return { volumeSectors: view.getUint32(PVD_VOLUME_SECTORS_AT, true), filesEnd };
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
