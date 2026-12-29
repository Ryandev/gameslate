import fs from 'node:fs';

/** Positioned reads from a file; bytes past the end stay zero, as with `fs.readSync`. */
export interface BinaryReader {
    /** A zero-filled buffer of `size` bytes with whatever the file has at `offset`. */
    read(offset: number, size: number): Buffer;
    /** Like `read`, but null when fewer than `minBytes` could be read. */
    readAtLeast(offset: number, size: number, minBytes: number): Buffer | null;
}

/**
 * Opens a file for a parser and always closes it. Any read error (a vanished `/proc/<pid>/exe`, a
 * permission change) gives null: the caller treats the binary as unrecognised.
 */
export function withBinaryFile<T>(file: string, parse: (r: BinaryReader) => T | null): T | null {
    let fd: number | null = null;
    try {
        /* a FIFO or a device named like a program is no program, and must not hold the reader */
        const opened = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
        fd = opened;
        if (!fs.fstatSync(opened).isFile()) return null;
        const readInto = (offset: number, size: number) => {
            const buf = Buffer.alloc(size);
            return { buf, n: fs.readSync(opened, buf, 0, size, offset) };
        };
        return parse({
            read: (offset, size) => readInto(offset, size).buf,
            readAtLeast: (offset, size, minBytes) => {
                const { buf, n } = readInto(offset, size);
                return n < minBytes ? null : buf;
            },
        });
    } catch {
        /* Recovered: unreadable or truncated mid-read: not a binary we can identify. */
        return null;
    } finally {
        if (fd !== null) {
            try {
                fs.closeSync(fd);
            } catch {
                /* Recovered: closing a read-only fd can't lose data; the result is already decided. */
            }
        }
    }
}
