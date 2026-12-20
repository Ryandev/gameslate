/* eslint-disable gameslate/no-manual-guard -- tools/unpack-preset.mjs loads this file with Node alone, which can't resolve the sdk index (code-quality.md, "Guards") */
import path from 'node:path';
import zlib from 'node:zlib';

/*
 * Reads a plugin's release zip, which comes from any URL and is untrusted. Only plain files and
 * folders are accepted, under relative names that can't leave the folder they're unpacked into;
 * a symlink, an absolute or `..` name, encryption, zip64, an unknown compression method, a CRC
 * mismatch, or more entries or bytes than the limits refuse the whole zip. Sizes are checked
 * before inflating and again by zlib, so a zip bomb stops at the limit.
 */

export interface ZipLimits {
    maxEntries: number;
    maxEntryBytes: number;
    maxTotalBytes: number;
}

export const PLUGIN_ZIP_LIMITS: ZipLimits = {
    maxEntries: 5000,
    maxEntryBytes: 32 * 1024 * 1024,
    maxTotalBytes: 128 * 1024 * 1024,
};

export interface ZipFile {
    /** relative, `/`-separated, checked by `safeEntryName` */
    name: string;
    data: Buffer;
}

const END_OF_CENTRAL = 0x06054b50;
const CENTRAL_HEADER = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const END_OF_CENTRAL_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const FLAG_ENCRYPTED = 1;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const ZIP64_MARK = 0xffffffff;
const HOST_UNIX = 3;
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const MSDOS_DIRECTORY = 0x10;
const FIRST_PRINTABLE = 0x20;

/** Why `name` may not be unpacked, or null. Folders end in `/`. */
export function unsafeEntryName(name: string): string | null {
    if (name === '' || name.length > 400) return 'an empty or overlong name';
    if (name.includes('\\') || [...name].some(c => c.charCodeAt(0) < FIRST_PRINTABLE))
        return 'a backslash or control character';
    if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return 'an absolute path';
    const parts = (name.endsWith('/') ? name.slice(0, -1) : name).split('/');
    if (parts.some(p => p === '' || p === '.' || p === '..')) return 'an empty, "." or ".." part';
    return null;
}

function findEndOfCentral(zip: Buffer): number {
    const earliest = Math.max(0, zip.length - END_OF_CENTRAL_BYTES - MAX_COMMENT_BYTES);
    for (let at = zip.length - END_OF_CENTRAL_BYTES; at >= earliest; at--) {
        if (zip.readUInt32LE(at) === END_OF_CENTRAL) return at;
    }
    throw new Error('not a zip (no end of central directory)');
}

interface CentralEntry {
    name: string;
    flags: number;
    method: number;
    crc: number;
    compressedBytes: number;
    bytes: number;
    madeBy: number;
    attributes: number;
    localOffset: number;
}

function readCentral(zip: Buffer, at: number): CentralEntry & { next: number } {
    if (at + CENTRAL_HEADER_BYTES > zip.length || zip.readUInt32LE(at) !== CENTRAL_HEADER)
        throw new Error('a damaged central directory');
    const nameBytes = zip.readUInt16LE(at + 28);
    const extraBytes = zip.readUInt16LE(at + 30);
    const commentBytes = zip.readUInt16LE(at + 32);
    const nameAt = at + CENTRAL_HEADER_BYTES;
    if (nameAt + nameBytes > zip.length) throw new Error('a damaged central directory');
    return {
        madeBy: zip.readUInt16LE(at + 4) >> 8,
        flags: zip.readUInt16LE(at + 8),
        method: zip.readUInt16LE(at + 10),
        crc: zip.readUInt32LE(at + 16),
        compressedBytes: zip.readUInt32LE(at + 20),
        bytes: zip.readUInt32LE(at + 24),
        attributes: zip.readUInt32LE(at + 38),
        localOffset: zip.readUInt32LE(at + 42),
        name: zip.toString('utf8', nameAt, nameAt + nameBytes),
        next: nameAt + nameBytes + extraBytes + commentBytes,
    };
}

/** 'file' or 'folder'; throws for a symlink or any other special file. */
function entryKind(e: CentralEntry): 'file' | 'folder' {
    const unixMode = e.madeBy === HOST_UNIX ? e.attributes >>> 16 : 0;
    const type = unixMode & S_IFMT;
    if (type !== 0 && type !== S_IFREG && type !== S_IFDIR)
        throw new Error(`${e.name}: a symlink or special file`);
    const folder =
        e.name.endsWith('/') || type === S_IFDIR || (e.attributes & MSDOS_DIRECTORY) !== 0;
    if (folder && (!e.name.endsWith('/') || e.bytes !== 0))
        throw new Error(`${e.name}: a folder entry with a file's name or contents`);
    return folder ? 'folder' : 'file';
}

function inflateEntry(zip: Buffer, e: CentralEntry): Buffer {
    const at = e.localOffset;
    if (at + LOCAL_HEADER_BYTES > zip.length || zip.readUInt32LE(at) !== LOCAL_HEADER)
        throw new Error(`${e.name}: a damaged local header`);
    const start = at + LOCAL_HEADER_BYTES + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
    const end = start + e.compressedBytes;
    if (end > zip.length) throw new Error(`${e.name}: its data runs past the end of the zip`);
    const raw = zip.subarray(start, end);
    let data: Buffer;
    if (e.method === METHOD_STORED) data = Buffer.from(raw);
    else if (e.method === METHOD_DEFLATE) {
        try {
            /* zlib stops at the declared size, so a bomb can't fill memory */
            data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, e.bytes) });
        } catch (err) {
            throw new Error(
                `${e.name}: doesn't inflate to its size (${err instanceof Error ? err.message : String(err)})`,
            );
        }
    } else throw new Error(`${e.name}: compression method ${e.method} isn't supported`);
    if (data.length !== e.bytes) throw new Error(`${e.name}: isn't the size the zip says`);
    if (zlib.crc32(data) !== e.crc) throw new Error(`${e.name}: CRC mismatch`);
    return data;
}

/** The zip's files (folders are implied by names); throws on anything unsafe or damaged. */
export function readZip(zip: Buffer, limits: ZipLimits = PLUGIN_ZIP_LIMITS): ZipFile[] {
    const end = findEndOfCentral(zip);
    const count = zip.readUInt16LE(end + 10);
    if (count === 0xffff || zip.readUInt32LE(end + 16) === ZIP64_MARK)
        throw new Error('zip64 archives are not supported');
    if (count > limits.maxEntries) throw new Error(`more than ${limits.maxEntries} entries`);
    const entries: CentralEntry[] = [];
    let at = zip.readUInt32LE(end + 16);
    let total = 0;
    const names = new Set<string>();
    for (let i = 0; i < count; i++) {
        const e = readCentral(zip, at);
        at = e.next;
        const unsafe = unsafeEntryName(e.name);
        if (unsafe) throw new Error(`${JSON.stringify(e.name)}: ${unsafe}`);
        if (names.has(e.name)) throw new Error(`${e.name}: listed twice`);
        names.add(e.name);
        if (e.flags & FLAG_ENCRYPTED) throw new Error(`${e.name}: encrypted`);
        if (e.bytes === ZIP64_MARK || e.compressedBytes === ZIP64_MARK)
            throw new Error('zip64 archives are not supported');
        if (e.bytes > limits.maxEntryBytes)
            throw new Error(`${e.name}: larger than ${limits.maxEntryBytes} bytes`);
        total += e.bytes;
        if (total > limits.maxTotalBytes)
            throw new Error(`more than ${limits.maxTotalBytes} bytes unpacked`);
        if (entryKind(e) === 'file') entries.push(e);
    }
    return entries.map(e => ({ name: e.name, data: inflateEntry(zip, e) }));
}

/** The one folder every entry is under (`<id>/…`), as a plugin release has. */
export function topFolder(files: readonly ZipFile[]): string {
    const tops = new Set(files.map(f => f.name.split('/')[0]));
    const [top] = tops;
    if (tops.size !== 1 || top === undefined || files.some(f => !f.name.includes('/')))
        throw new Error('a plugin zip holds exactly one folder, named after the plugin');
    return top;
}

/** Path of `name` inside `root`; throws if it would land outside (a second guard after
 * `unsafeEntryName`). */
export function insideFolder(root: string, name: string): string {
    const target = path.resolve(root, name);
    if (!target.startsWith(`${path.resolve(root)}${path.sep}`))
        throw new Error(`${name}: outside the plugin's folder`);
    return target;
}
