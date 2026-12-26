import { withBinaryFile, type BinaryReader } from './binary-file.js';

export interface PeBinaryInfo {
    is64Bit: boolean;
    isDynamicBase: boolean;
    imageBase: bigint;
    buildId: string | null;
    pdbPath: string | null;
}

const IMAGE_FILE_MACHINE_AMD64 = 0x8664;
const IMAGE_NT_OPTIONAL_HDR64_MAGIC = 0x020b;
const IMAGE_NT_OPTIONAL_HDR32_MAGIC = 0x010b;
const IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE = 0x0040;
const IMAGE_DEBUG_TYPE_CODEVIEW = 2;
const IMAGE_DIRECTORY_ENTRY_DEBUG = 6;
const SECTION_HEADER_BYTES = 40;
const DEBUG_ENTRY_BYTES = 28;
const MIN_CODEVIEW_BYTES = 24;
const MAX_CODEVIEW_BYTES = 4096;

interface PeHeaders {
    peOffset: number;
    numSections: number;
    optSize: number;
    opt: Buffer;
    is64Bit: boolean;
}

/** The "PE\0\0" file header behind the DOS stub, and where it is. */
function readFileHeader(r: BinaryReader): { peOffset: number; nt: Buffer } | null {
    const dos = r.readAtLeast(0, 64, 64);
    if (!dos || dos[0] !== 0x4d || dos[1] !== 0x5a) return null; // "MZ"
    const peOffset = dos.readUInt32LE(0x3c);
    if (peOffset < 0x40 || peOffset > 1024 * 1024) return null;
    const nt = r.readAtLeast(peOffset, 24, 24);
    if (!nt || nt[0] !== 0x50 || nt[1] !== 0x45 || nt[2] !== 0 || nt[3] !== 0) return null;
    return { peOffset, nt };
}

/** The optional header; null for anything that isn't an x86/x64 PE image. */
function readHeaders(r: BinaryReader): PeHeaders | null {
    const file = readFileHeader(r);
    if (!file) return null;
    const { peOffset, nt } = file;
    const machine = nt.readUInt16LE(4);
    const numSections = nt.readUInt16LE(6);
    const optSize = nt.readUInt16LE(20);
    if (optSize < 96 || optSize > 4096 || numSections > 96) return null;
    const opt = r.readAtLeast(peOffset + 24, optSize, optSize);
    if (!opt) return null;
    const magic = opt.readUInt16LE(0);
    const is64Bit = magic === IMAGE_NT_OPTIONAL_HDR64_MAGIC && machine === IMAGE_FILE_MACHINE_AMD64;
    if (!is64Bit && magic !== IMAGE_NT_OPTIONAL_HDR32_MAGIC) return null;
    return { peOffset, numSections, optSize, opt, is64Bit };
}

/** The debug directory's RVA and size from the optional header's data directories. */
function debugDirectory(h: PeHeaders): { rva: number; size: number } | null {
    const countOffset = h.is64Bit ? 108 : 92;
    const dirsOffset = h.is64Bit ? 112 : 96;
    if (h.optSize < dirsOffset) return null;
    const entry = dirsOffset + IMAGE_DIRECTORY_ENTRY_DEBUG * 8;
    if (h.opt.readUInt32LE(countOffset) <= IMAGE_DIRECTORY_ENTRY_DEBUG || h.optSize < entry + 8) {
        return null;
    }
    const rva = h.opt.readUInt32LE(entry);
    const size = h.opt.readUInt32LE(entry + 4);
    return rva === 0 || size < DEBUG_ENTRY_BYTES || size > 65536 ? null : { rva, size };
}

/** RVA → file offset through the section table (null when no section's raw data holds it). */
export function rvaToFileOffset(sections: Buffer, count: number, rva: number): number | null {
    for (let i = 0; i < count; i++) {
        const base = i * SECTION_HEADER_BYTES;
        const virtualSize = sections.readUInt32LE(base + 8);
        const virtualAddr = sections.readUInt32LE(base + 12);
        const rawSize = sections.readUInt32LE(base + 16);
        const rawPtr = sections.readUInt32LE(base + 20);
        const inSection = rva >= virtualAddr && rva < virtualAddr + Math.max(virtualSize, rawSize);
        if (inSection && rva - virtualAddr < rawSize) return rawPtr + (rva - virtualAddr);
    }
    return null;
}

/** A CodeView "RSDS" record: the PDB GUID (the build id) and the PDB path. */
export function parseRsds(cv: Buffer): { buildId: string; pdbPath: string } | null {
    if (cv[0] !== 0x52 || cv[1] !== 0x53 || cv[2] !== 0x44 || cv[3] !== 0x53) return null;
    const nul = cv.indexOf(0, 24);
    return {
        buildId: cv.subarray(4, 20).toString('hex'),
        pdbPath: cv.toString('utf8', 24, nul === -1 ? cv.length : nul),
    };
}

function findCodeView(
    r: BinaryReader,
    debug: Buffer,
    toFileOffset: (rva: number) => number | null,
): { buildId: string; pdbPath: string } | null {
    for (let i = 0; i < Math.floor(debug.length / DEBUG_ENTRY_BYTES); i++) {
        const off = i * DEBUG_ENTRY_BYTES;
        const size = debug.readUInt32LE(off + 16);
        if (debug.readUInt32LE(off + 12) !== IMAGE_DEBUG_TYPE_CODEVIEW) continue;
        if (size < MIN_CODEVIEW_BYTES || size > MAX_CODEVIEW_BYTES) continue;
        const ptr = debug.readUInt32LE(off + 24);
        const cvOffset = ptr > 0 ? ptr : toFileOffset(debug.readUInt32LE(off + 20));
        const cv = cvOffset === null ? null : r.readAtLeast(cvOffset, size, MIN_CODEVIEW_BYTES);
        const rsds = cv ? parseRsds(cv) : null;
        if (rsds) return rsds;
    }
    return null;
}

function parsePe(r: BinaryReader): PeBinaryInfo | null {
    const h = readHeaders(r);
    if (!h) return null;
    const base = {
        is64Bit: h.is64Bit,
        isDynamicBase: (h.opt.readUInt16LE(70) & IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE) !== 0,
        imageBase: h.is64Bit ? h.opt.readBigUInt64LE(24) : BigInt(h.opt.readUInt32LE(28)),
        buildId: null,
        pdbPath: null,
    };
    const dir = debugDirectory(h);
    if (!dir) return base;
    const sections = r.readAtLeast(
        h.peOffset + 24 + h.optSize,
        h.numSections * SECTION_HEADER_BYTES,
        h.numSections * SECTION_HEADER_BYTES,
    );
    if (!sections) return base;
    const toFileOffset = (rva: number) => rvaToFileOffset(sections, h.numSections, rva);
    const debugOffset = toFileOffset(dir.rva);
    const debug =
        debugOffset === null ? null : r.readAtLeast(debugOffset, dir.size, DEBUG_ENTRY_BYTES);
    const cv = debug ? findCodeView(r, debug, toFileOffset) : null;
    return cv ? { ...base, ...cv } : base;
}

/**
 * Pure TypeScript PE32 / PE32+ (x86_64 Windows / Wine / Proton) header parser.
 * Extracts `ImageBase`, ASLR `DYNAMIC_BASE`, and the deterministic 16-byte CodeView
 * `RSDS` PDB GUID (`buildId`, 32 lowercase hex chars) without spawning external tools.
 */
export function parsePeFile(exePath: string): PeBinaryInfo | null {
    return withBinaryFile(exePath, parsePe);
}

/** The same parse over bytes already read, so a caller that hashes a file parses the very bytes it
 * hashed (WINGAME-05): null for anything that isn't an x86/x64 PE image. */
export function parsePeBytes(bytes: Buffer): PeBinaryInfo | null {
    const reader: BinaryReader = {
        read: (offset, size) => {
            const out = Buffer.alloc(size);
            bytes.copy(
                out,
                0,
                Math.min(offset, bytes.length),
                Math.min(offset + size, bytes.length),
            );
            return out;
        },
        readAtLeast: (offset, size, minBytes) =>
            offset + minBytes > bytes.length ? null : reader.read(offset, size),
    };
    return parsePe(reader);
}
