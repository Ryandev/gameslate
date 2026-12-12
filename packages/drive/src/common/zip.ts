import zlib from 'node:zlib';

/*
 * Zips as BizHawk's movies (`.bk2`) hold them: reading their files, and writing a stored
 * (uncompressed) one, for any console's movie.
 */

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_MIN_BYTES = 22;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const METHOD_STORED = 0;
const METHOD_DEFLATED = 8;

interface ZipFile {
    method: number;
    data: Buffer;
}

/** The zip's files, by name, in the order its directory lists them, still packed (no zip64: a movie is small). */
function zipDirectory(zip: Buffer): Map<string, ZipFile> {
    let eocd = -1;
    for (let at = zip.length - EOCD_MIN_BYTES; at >= 0; at--) {
        if (zip.readUInt32LE(at) === EOCD_SIG) {
            eocd = at;
            break;
        }
    }
    if (eocd < 0) throw new Error('not a zip (no end of central directory)');
    const count = zip.readUInt16LE(eocd + 10);
    const files = new Map<string, ZipFile>();
    let at = zip.readUInt32LE(eocd + 16);
    for (let i = 0; i < count; i++) {
        if (zip.readUInt32LE(at) !== CENTRAL_SIG)
            throw new Error('zip central directory is corrupt');
        const method = zip.readUInt16LE(at + 10);
        const compressed = zip.readUInt32LE(at + 20);
        const nameBytes = zip.readUInt16LE(at + 28);
        const extraBytes = zip.readUInt16LE(at + 30);
        const commentBytes = zip.readUInt16LE(at + 32);
        const local = zip.readUInt32LE(at + 42);
        const name = zip.toString(
            'utf8',
            at + CENTRAL_HEADER_BYTES,
            at + CENTRAL_HEADER_BYTES + nameBytes,
        );
        at += CENTRAL_HEADER_BYTES + nameBytes + extraBytes + commentBytes;
        if (files.has(name)) throw new Error(`the zip lists ${name} twice`);
        if (zip.readUInt32LE(local) !== LOCAL_SIG) throw new Error(`zip entry ${name} is corrupt`);
        const start =
            local +
            LOCAL_HEADER_BYTES +
            zip.readUInt16LE(local + 26) +
            zip.readUInt16LE(local + 28);
        files.set(name, { method, data: zip.subarray(start, start + compressed) });
    }
    return files;
}

function unpack(name: string, file: ZipFile): Buffer {
    if (file.method === METHOD_STORED) return Buffer.from(file.data);
    if (file.method === METHOD_DEFLATED) return zlib.inflateRawSync(file.data);
    throw new Error(`zip entry ${name} uses compression method ${file.method}`);
}

/** Every file of a zip, by name, in the order its directory lists them. */
export function readZipEntries(zip: Buffer): Map<string, Buffer> {
    return new Map([...zipDirectory(zip)].map(([name, file]) => [name, unpack(name, file)]));
}

/** One file of a zip, or undefined when it has none: only that file is unpacked. */
export function findZipEntry(zip: Buffer, name: string): Buffer | undefined {
    const file = zipDirectory(zip).get(name);
    return file && unpack(name, file);
}

/** One file of a zip, by name. */
export function readZipEntry(zip: Buffer, name: string): Buffer {
    const entry = findZipEntry(zip, name);
    if (!entry) throw new Error(`the zip has no ${name}`);
    return entry;
}

const ZIP_VERSION = 20;
/* 1980-01-01 00:00, the earliest DOS date: the converted movie's bytes don't depend on the clock */
const DOS_DATE = 0x21; /* (year - 1980) << 9 | month << 5 | day */

/** A zip of `files`, stored (not compressed), as BizHawk reads a `.bk2`. */
export function storedZip(files: ReadonlyArray<readonly [string, Buffer]>): Buffer {
    const parts: Buffer[] = [];
    const central: Buffer[] = [];
    let offset = 0;
    for (const [name, data] of files) {
        const nameBytes = Buffer.from(name);
        const crc = zlib.crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(LOCAL_SIG, 0);
        local.writeUInt16LE(ZIP_VERSION, 4);
        local.writeUInt16LE(DOS_DATE, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(CENTRAL_SIG, 0);
        entry.writeUInt16LE(ZIP_VERSION, 4);
        entry.writeUInt16LE(ZIP_VERSION, 6);
        entry.writeUInt16LE(DOS_DATE, 14);
        entry.writeUInt32LE(crc, 16);
        entry.writeUInt32LE(data.length, 20);
        entry.writeUInt32LE(data.length, 24);
        entry.writeUInt16LE(nameBytes.length, 28);
        entry.writeUInt32LE(offset, 42);
        parts.push(local, nameBytes, data);
        central.push(entry, nameBytes);
        offset += local.length + nameBytes.length + data.length;
    }
    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(EOCD_SIG, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, directory, end]);
}
