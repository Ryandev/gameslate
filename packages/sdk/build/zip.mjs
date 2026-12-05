import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/*
 * A zip writer for plugin releases: the build makes the zip itself, so the published manifest
 * can carry its sha256. Entries are deflated, sorted by name and dated 1980-01-01, so the same
 * files always give the same zip (and the same hash). No zip64: a plugin is a few MB.
 */

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL = 0x06054b50;
const METHOD_DEFLATE = 8;
const UNIX_VERSION_MADE_BY = (3 << 8) | 20;
const VERSION_NEEDED = 20;
/* 1980-01-01 00:00 in DOS date/time */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const DOS_TIME = 0;
const FILE_MODE = 0o100644;
const UTF8_NAMES = 1 << 11;

/**
 * A zip of `entries` (`name` with `/` separators; `mode` is the unix mode stored in the external
 * attributes, a regular 0644 file unless given).
 * @param {Array<{ name: string, data: Uint8Array, mode?: number }>} entries
 * @returns {Buffer}
 */
export function zipEntries(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const entry of [...entries].sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const name = Buffer.from(entry.name, 'utf8');
        const data = zlib.deflateRawSync(entry.data, { level: 9 });
        const crc = zlib.crc32(entry.data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(LOCAL_HEADER, 0);
        local.writeUInt16LE(VERSION_NEEDED, 4);
        local.writeUInt16LE(UTF8_NAMES, 6);
        local.writeUInt16LE(METHOD_DEFLATE, 8);
        local.writeUInt16LE(DOS_TIME, 10);
        local.writeUInt16LE(DOS_DATE, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(entry.data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(CENTRAL_HEADER, 0);
        central.writeUInt16LE(UNIX_VERSION_MADE_BY, 4);
        central.writeUInt16LE(VERSION_NEEDED, 6);
        central.writeUInt16LE(UTF8_NAMES, 8);
        central.writeUInt16LE(METHOD_DEFLATE, 10);
        central.writeUInt16LE(DOS_TIME, 12);
        central.writeUInt16LE(DOS_DATE, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(entry.data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(((entry.mode ?? FILE_MODE) << 16) >>> 0, 38);
        central.writeUInt32LE(offset, 42);
        locals.push(local, name, data);
        centrals.push(central, name);
        offset += local.length + name.length + data.length;
    }
    const centralSize = centrals.reduce((n, b) => n + b.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(END_OF_CENTRAL, 0);
    end.writeUInt16LE(centrals.length / 2, 8);
    end.writeUInt16LE(centrals.length / 2, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, end]);
}

/**
 * A zip of folder `dir`, its files under `<prefix>/`.
 * @param {string} dir
 * @param {string} prefix
 * @returns {Buffer}
 */
export function zipFolder(dir, prefix) {
    const files = fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => path.join(e.parentPath, e.name));
    return zipEntries(
        files.map(file => ({
            name: `${prefix}/${path.relative(dir, file).split(path.sep).join('/')}`,
            data: fs.readFileSync(file),
        })),
    );
}
