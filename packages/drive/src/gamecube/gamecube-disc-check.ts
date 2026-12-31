import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { DiscReport } from '../common/disc-report.js';
import { guard } from '@mabelguide/sdk';

/*
 * Whether a GameCube image is a disc the game can read. A repacked image can keep the disc's id,
 * its revision and its program's sha1, and still put files where the console can't start a read:
 * a disc read starts on a multiple of 4 bytes.
 */

const DISC_BYTES = 1_459_978_240;
const READ_ALIGNMENT_BYTES = 4;
const PROGRAM_OFFSET_AT = 0x420;
const FILE_TABLE_OFFSET_AT = 0x424;
const FILE_TABLE_BYTES_AT = 0x428;
const HEADER_BYTES = 0x440;
const PROGRAM_HEADER_BYTES = 0x100;
const PROGRAM_SECTIONS = 18;
const PROGRAM_SIZES_AT = 0x90;
const FILE_ENTRY_BYTES = 12;
const FILES_NAMED = 5;
const READ_BYTES = 1024 * 1024;
/* a real table is under 1 MB; the size is the image's own word */
const MAX_FILE_TABLE_BYTES = 16 * 1024 * 1024;
const MAX_PROGRAM_BYTES = 24 * 1024 * 1024;

type ReadAt = (offset: number, length: number, what: string) => Buffer;

function readProgram(read: ReadAt, at: number): Buffer {
    const header = read(at, PROGRAM_HEADER_BYTES, 'the program');
    let end = PROGRAM_HEADER_BYTES;
    for (let i = 0; i < PROGRAM_SECTIONS; i++)
        end = Math.max(
            end,
            header.readUInt32BE(i * 4) + header.readUInt32BE(PROGRAM_SIZES_AT + i * 4),
        );
    guard(end <= MAX_PROGRAM_BYTES, 'the program is larger than the console’s memory');
    return read(at, end, 'the program');
}

interface DiscFile {
    name: string;
    offset: number;
    bytes: number;
}

function filesOf(table: Buffer): DiscFile[] {
    const entries = table.length < FILE_ENTRY_BYTES ? 0 : table.readUInt32BE(8);
    const names = entries * FILE_ENTRY_BYTES;
    guard(entries > 0 && names <= table.length, 'the file table is cut short');
    const files: DiscFile[] = [];
    for (let at = FILE_ENTRY_BYTES; at < names; at += FILE_ENTRY_BYTES) {
        const word = table.readUInt32BE(at);
        const isFolder = word >>> 24 !== 0;
        if (isFolder) continue;
        const from = names + (word & 0xffffff);
        const end = table.indexOf(0, from);
        const name = table.toString('latin1', from, end < 0 ? table.length : end);
        files.push({
            name,
            offset: table.readUInt32BE(at + 4),
            bytes: table.readUInt32BE(at + 8),
        });
    }
    return files;
}

function problemOf(files: readonly DiscFile[], what: string): string[] {
    const named = files.slice(0, FILES_NAMED).map(f => f.name);
    const more = files.length > FILES_NAMED ? ' …' : '';
    return files.length ? [`files that ${what}: ${files.length} (${named.join(', ')}${more})`] : [];
}

function sha1Of(fd: number): string {
    const hash = createHash('sha1');
    const chunk = Buffer.alloc(READ_BYTES);
    for (let at = 0; ;) {
        const read = fs.readSync(fd, chunk, 0, chunk.length, at);
        if (read === 0) return hash.digest('hex');
        hash.update(chunk.subarray(0, read));
        at += read;
    }
}

/** What `file`, a whole GameCube image, holds. */
export function checkGameCubeDisc(file: string): DiscReport {
    const fd = fs.openSync(file, 'r');
    try {
        const size = fs.fstatSync(fd).size;
        const read: ReadAt = (offset, length, what) => {
            guard(offset + length <= size, `${what} lies past the image's end`);
            const bytes = Buffer.alloc(length);
            guard(fs.readSync(fd, bytes, 0, length, offset) === length, `${what} can't be read`);
            return bytes;
        };
        const header = read(0, HEADER_BYTES, 'the header');
        const program = readProgram(read, header.readUInt32BE(PROGRAM_OFFSET_AT));
        const tableBytes = header.readUInt32BE(FILE_TABLE_BYTES_AT);
        guard(tableBytes <= MAX_FILE_TABLE_BYTES, 'the file table is too large to be one');
        const files = filesOf(
            read(header.readUInt32BE(FILE_TABLE_OFFSET_AT), tableBytes, 'the file table'),
        );
        return {
            facts: [
                `size: ${size} bytes${size === DISC_BYTES ? ', a whole disc' : ''}`,
                `program (main.dol) sha1: ${createHash('sha1').update(program).digest('hex')}`,
                `files: ${files.length}`,
                `sha1 of this copy, the one to pin: ${sha1Of(fd)}`,
            ],
            wrong: [
                ...(size === DISC_BYTES
                    ? []
                    : [`a whole disc is ${DISC_BYTES} bytes: this one is cut or repacked`]),
                ...problemOf(
                    files.filter(f => f.offset % READ_ALIGNMENT_BYTES !== 0),
                    `start off a multiple of ${READ_ALIGNMENT_BYTES}, where the console can't read`,
                ),
                ...problemOf(
                    files.filter(f => f.offset + f.bytes > size),
                    "end past the image's end",
                ),
            ],
            notChecked: [],
            checked:
                'checked: the size, and where each file starts and ends. What the files hold was not: they carry no checksum, so only the sha1, found on a published list, says they are right',
        };
    } finally {
        fs.closeSync(fd);
    }
}
