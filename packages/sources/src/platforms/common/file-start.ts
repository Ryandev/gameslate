import fs from 'node:fs';

/**
 * Up to `length` bytes from the start of a regular file, judged by what was opened (a path can
 * change between a check and a read; a FIFO would block): null when it isn't there or isn't a
 * file, which is expected (a command line names many things that aren't a console's game); any
 * other failure (EACCES, EIO) is thrown.
 */
export function readFileStart(filePath: string, length: number): Uint8Array | null {
    return readFileAt(filePath, 0, length);
}

/** As readFileStart, from `offset`: fewer bytes past the file's end. */
export function readFileAt(filePath: string, offset: number, length: number): Uint8Array | null {
    let fd: number;
    try {
        fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    } catch (e) {
        if (e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) {
            return null;
        }
        throw e;
    }
    try {
        if (!fs.fstatSync(fd).isFile()) return null;
        const start = new Uint8Array(length);
        return start.subarray(0, fs.readSync(fd, start, 0, length, offset));
    } finally {
        fs.closeSync(fd);
    }
}
