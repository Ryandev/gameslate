import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { UpdateRefused } from './signed-files.js';

/*
 * Opens a release's tarball (docs/specs/linux-install.md, LINUXINSTALL-58), whose sha256 was already
 * the signed entry's. It reads only what the release tools write (tools/reproducible-tar.mjs): plain
 * ustar files and folders. Anything else in it stops the update, and nothing is written outside `into`.
 */

const BLOCK = 512;
/* a release unpacks to some 60 MB */
const LIMITS = { bytes: 1024 * 1024 * 1024, entries: 20_000 };
const FILE_TYPES = new Set(['0', '\0']);
const FOLDER_TYPE = '5';

interface TarEntry {
    name: string;
    folder: boolean;
    executable: boolean;
    data: Buffer;
}

const refuse = (): never => {
    throw new UpdateRefused('files-mismatch');
};

const textAt = (header: Buffer, offset: number, length: number): string => {
    const field = header.subarray(offset, offset + length);
    const end = field.indexOf(0);
    return field.toString('utf8', 0, end === -1 ? length : end);
};

const octalAt = (header: Buffer, offset: number, length: number): number => {
    const text = textAt(header, offset, length).trim();
    return /^[0-7]+$/.test(text) ? parseInt(text, 8) : refuse();
};

const CHECKSUM_AT = 148;
const CHECKSUM_LENGTH = 8;

function checksumHolds(header: Buffer): boolean {
    let sum = 0;
    for (const [at, byte] of header.entries())
        sum += at >= CHECKSUM_AT && at < CHECKSUM_AT + CHECKSUM_LENGTH ? 0x20 : byte;
    return sum === octalAt(header, CHECKSUM_AT, CHECKSUM_LENGTH);
}

/* the entry's name below `top`, or '' for `top` itself */
function nameInside(header: Buffer, top: string): string {
    const prefix = textAt(header, 345, 155);
    const name = textAt(header, 0, 100);
    /* a folder's name ends with a slash */
    const whole = (prefix === '' ? name : `${prefix}/${name}`).replace(/\/$/, '');
    const parts = whole.split('/');
    if (parts.shift() !== top) return refuse();
    /* an empty part is an absolute name or a doubled slash */
    if (parts.some(part => part === '' || part === '.' || part === '..' || /\\|\p{Cc}/u.test(part)))
        return refuse();
    return parts.join('/');
}

function* entriesOf(tar: Buffer, top: string): Generator<TarEntry> {
    for (let at = 0; at + BLOCK <= tar.length;) {
        const header = tar.subarray(at, at + BLOCK);
        if (header.every(byte => byte === 0)) return;
        if (!checksumHolds(header)) refuse();
        const type = String.fromCharCode(header[156] ?? 0);
        const folder = type === FOLDER_TYPE;
        if (!folder && !FILE_TYPES.has(type)) refuse();
        const size = folder ? 0 : octalAt(header, 124, 12);
        const start = at + BLOCK;
        if (start + size > tar.length) refuse();
        yield {
            name: nameInside(header, top),
            folder,
            executable: (octalAt(header, 100, 8) & 0o111) !== 0,
            data: tar.subarray(start, start + size),
        };
        at = start + Math.ceil(size / BLOCK) * BLOCK;
    }
    /* a whole archive ends with empty blocks */
    refuse();
}

function gunzip(bytes: Buffer, maxOutputLength: number): Buffer {
    try {
        return zlib.gunzipSync(bytes, { maxOutputLength });
    } catch {
        /* Reported: refused, as not a gzip file, or one that unpacks to more than a release does */
        return refuse();
    }
}

/** Writes the release's files into `into`, a folder this run made: `top` is the one folder the tarball
 * may hold. A name that comes twice is refused, so nothing it wrote is ever written again. */
export function unpackRelease(tarball: Buffer, top: string, into: string, limits = LIMITS): void {
    const seen = new Set<string>();
    for (const entry of entriesOf(gunzip(tarball, limits.bytes), top)) {
        if (seen.has(entry.name) || seen.size >= limits.entries) refuse();
        seen.add(entry.name);
        const target = path.join(into, entry.name);
        if (entry.folder) {
            fs.mkdirSync(target, { recursive: true });
            continue;
        }
        if (entry.name === '') refuse();
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, entry.data, {
            flag: 'wx',
            mode: entry.executable ? 0o755 : 0o644,
        });
    }
}
