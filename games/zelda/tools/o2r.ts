import type { InputFile } from '@gameslate/sdk';
/* the pure build: the package's Node entry pulls in worker_threads, which the sandbox lacks */
import { inflateSync } from 'fflate/browser';

/*
 * A libultraship O2R archive (a zip of resources, `oot.o2r` / `mm.o2r` and mods) read through the
 * asset sandbox's InputFile: the central directory once, then each resource on demand. Stored and
 * deflated entries, and ZIP64 (archives with more than 65535 entries). Replaces Python's zipfile
 * in tools/extract-zelda-local-assets.py.
 */

const EOCD_SIG = 0x06054b50;
const EOCD_BYTES = 22;
const MAX_COMMENT = 0xffff;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_EOCD_SIG = 0x06064b50;
const CENTRAL_SIG = 0x02014b50;
const CENTRAL_BYTES = 46;
const LOCAL_SIG = 0x04034b50;
const LOCAL_BYTES = 30;
const ZIP64_EXTRA = 0x0001;
const STORED = 0;
const DEFLATED = 8;
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;

interface Entry {
    method: number;
    crc32: number;
    compressedSize: number;
    size: number;
    localHeader: number;
}

/* zip's CRC-32 (IEEE 802.3, reflected): a damaged archive must not decode into garbage silently */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/* general-purpose flag bit 11: the name is UTF-8 */
const UTF8_FLAG = 0x0800;

/**
 * An entry's name. The sandbox has no TextDecoder, so UTF-8 is decoded here. A non-ASCII name
 * without the UTF-8 flag is code page 437 to Python's zipfile; no archive seen uses one, so it's
 * refused rather than read differently from the Python renderer.
 */
function entryName(bytes: Uint8Array, utf8: boolean, archive: string): string {
    if (bytes.every(b => b < 0x80)) return String.fromCharCode(...bytes);
    if (!utf8) throw new Error(`${archive}: an entry name is neither ASCII nor flagged UTF-8`);
    let out = '';
    for (let i = 0; i < bytes.length;) {
        const b = bytes[i] ?? 0;
        const extra = b >= 0xf0 ? 3 : b >= 0xe0 ? 2 : b >= 0xc0 ? 1 : 0;
        let cp = extra === 0 ? b : b & (0x3f >> extra);
        for (let k = 1; k <= extra; k++) cp = (cp << 6) | ((bytes[i + k] ?? 0) & 0x3f);
        out += String.fromCodePoint(cp);
        i += extra + 1;
    }
    return out;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/* JS numbers hold exact integers to 2^53: plenty for any archive the sandbox may read. */
const u64 = (v: DataView, at: number) =>
    v.getUint32(at, true) + v.getUint32(at + 4, true) * 0x1_0000_0000;

/** Where the central directory is and how many entries it has (ZIP64 when the classic fields overflow). */
function findCentralDirectory(file: InputFile): { offset: number; count: number } {
    const tailLength = Math.min(file.size, EOCD_BYTES + MAX_COMMENT + ZIP64_LOCATOR_BYTES);
    const tailStart = file.size - tailLength;
    const tail = view(file.read(tailStart, tailLength));
    let eocd = -1;
    for (let at = tailLength - EOCD_BYTES; at >= 0; at--) {
        if (tail.getUint32(at, true) === EOCD_SIG) {
            eocd = at;
            break;
        }
    }
    if (eocd < 0) throw new Error(`${file.name}: not a zip archive (no end of central directory)`);
    const count = tail.getUint16(eocd + 10, true);
    const offset = tail.getUint32(eocd + 16, true);
    if (count !== U16_MAX && offset !== U32_MAX) return { offset, count };
    const locator = eocd - ZIP64_LOCATOR_BYTES;
    if (locator < 0 || tail.getUint32(locator, true) !== ZIP64_LOCATOR_SIG) {
        throw new Error(`${file.name}: ZIP64 archive without its locator`);
    }
    const z = view(file.read(u64(tail, locator + 8), 56));
    if (z.getUint32(0, true) !== ZIP64_EOCD_SIG)
        throw new Error(`${file.name}: bad ZIP64 directory`);
    return { offset: u64(z, 48), count: u64(z, 32) };
}

/** A central-directory entry's sizes and offset, taking ZIP64 values from its extra field. */
function entrySizes(d: DataView, at: number, extra: DataView): Omit<Entry, 'method' | 'crc32'> {
    let size = d.getUint32(at + 24, true);
    let compressedSize = d.getUint32(at + 20, true);
    let localHeader = d.getUint32(at + 42, true);
    for (let e = 0; e + 4 <= extra.byteLength;) {
        const id = extra.getUint16(e, true);
        const length = extra.getUint16(e + 2, true);
        if (id === ZIP64_EXTRA) {
            let f = e + 4;
            const next = () => {
                const v = u64(extra, f);
                f += 8;
                return v;
            };
            if (size === U32_MAX) size = next();
            if (compressedSize === U32_MAX) compressedSize = next();
            if (localHeader === U32_MAX) localHeader = next();
        }
        e += 4 + length;
    }
    return { size, compressedSize, localHeader };
}

/* the sandbox refuses a single input read over 64 MiB (asset-sandbox maxReadBytes); 4K texture
 * packs hold 64 MiB textures (MM Reloaded's skies), so big entries are read in pieces */
export const READ_CHUNK_BYTES = 32 * 1024 * 1024;

/** `length` bytes from `start`, read in pieces of at most `chunk` bytes. */
export function readChunked(
    file: InputFile,
    start: number,
    length: number,
    chunk = READ_CHUNK_BYTES,
): Uint8Array {
    if (length <= chunk) return file.read(start, length);
    const out = new Uint8Array(length);
    for (let at = 0; at < length; at += chunk)
        out.set(file.read(start + at, Math.min(chunk, length - at)), at);
    return out;
}

export class O2rArchive {
    private constructor(
        private readonly file: InputFile,
        private readonly entries: Map<string, Entry>,
    ) {}

    static open(file: InputFile): O2rArchive {
        const { offset, count } = findCentralDirectory(file);
        const dir = readChunked(file, offset, file.size - offset);
        const d = view(dir);
        const entries = new Map<string, Entry>();
        let at = 0;
        for (let i = 0; i < count; i++) {
            if (d.getUint32(at, true) !== CENTRAL_SIG) {
                throw new Error(`${file.name}: central directory entry ${i} is damaged`);
            }
            const nameLength = d.getUint16(at + 28, true);
            const extraLength = d.getUint16(at + 30, true);
            const commentLength = d.getUint16(at + 32, true);
            const nameStart = at + CENTRAL_BYTES;
            const name = entryName(
                dir.subarray(nameStart, nameStart + nameLength),
                (d.getUint16(at + 8, true) & UTF8_FLAG) !== 0,
                file.name,
            );
            const extra = view(
                dir.subarray(nameStart + nameLength, nameStart + nameLength + extraLength),
            );
            entries.set(name, {
                method: d.getUint16(at + 10, true),
                crc32: d.getUint32(at + 16, true),
                ...entrySizes(d, at, extra),
            });
            at = nameStart + nameLength + extraLength + commentLength;
        }
        return new O2rArchive(file, entries);
    }

    get name(): string {
        return this.file.name;
    }

    has(path: string): boolean {
        return this.entries.has(path);
    }

    paths(): IterableIterator<string> {
        return this.entries.keys();
    }

    /** A resource's bytes, or undefined when the archive doesn't have it. */
    read(path: string): Uint8Array | undefined {
        const entry = this.entries.get(path);
        if (!entry) return undefined;
        const local = view(this.file.read(entry.localHeader, LOCAL_BYTES));
        if (local.getUint32(0, true) !== LOCAL_SIG) {
            throw new Error(`${this.file.name}: ${path} has no local header`);
        }
        const start =
            entry.localHeader + LOCAL_BYTES + local.getUint16(26, true) + local.getUint16(28, true);
        const data = readChunked(this.file, start, entry.compressedSize);
        const out = this.decompress(path, entry, data);
        if (out.length !== entry.size || crc32(out) !== entry.crc32) {
            throw new Error(`${this.file.name}: ${path} is damaged (size or checksum mismatch)`);
        }
        return out;
    }

    private decompress(path: string, entry: Entry, data: Uint8Array): Uint8Array {
        if (entry.method === STORED) return data;
        /* inflating into a buffer of the declared size would silently cut a longer stream: let
         * it grow, and the size check above catches the mismatch */
        if (entry.method === DEFLATED) return inflateSync(data);
        throw new Error(`${this.file.name}: ${path} uses compression method ${entry.method}`);
    }
}
