import type { LoadedBuild } from './elf.js';
import { parseRsds } from './pe.js';

/*
 * The build id of a PE image as it sits in a process's memory (WINGAME-07), read through
 * `read(offset, length)` from the image's load address. New code on hostile input: every length
 * is bounded before it is read, and anything odd is "no build id", never a throw.
 */

const IMAGE_FILE_MACHINE_AMD64 = 0x8664;
const OPTIONAL_HEADER64_MAGIC = 0x020b;
const DEBUG_DIRECTORY = 6;
const DEBUG_ENTRY_BYTES = 28;
const IMAGE_DEBUG_TYPE_CODEVIEW = 2;
const MAX_NT_OFFSET = 0x1000;
const MIN_CODEVIEW_BYTES = 24;
const MAX_CODEVIEW_BYTES = 4096;
const MAX_DEBUG_BYTES = 65536;

export type ReadImage = (offset: number, length: number) => Buffer | null;

/** The CodeView build id (32 lower-case hex digits) of the x64 image at offset 0, or null. */
export function buildIdInMemory(read: ReadImage): string | null {
    const opt = optionalHeader(read);
    if (opt === null || opt.readUInt32LE(108) <= DEBUG_DIRECTORY) return null;
    const dirAt = 112 + DEBUG_DIRECTORY * 8;
    const rva = opt.readUInt32LE(dirAt);
    const size = opt.readUInt32LE(dirAt + 4);
    if (rva === 0 || size < DEBUG_ENTRY_BYTES || size > MAX_DEBUG_BYTES) return null;
    const debug = read(rva, size);
    return debug && debug.length >= size ? codeViewId(read, debug) : null;
}

/** The build id of a Windows library loaded in a game under Proton, as `mappedElfBuildId` is for a
 * Linux one: a read that fails is `unreadable`, never `none`. So is a part that is all zeros: the
 * library's pages can be there before they are filled, and `none` is final for a session. */
export function mappedPeBuildId(read: ReadImage): LoadedBuild {
    let isUnread = false;
    const id = buildIdInMemory((offset, length) => {
        const bytes = read(offset, length);
        isUnread ||= bytes === null || bytes.every(byte => byte === 0);
        return bytes;
    });
    if (id !== null) return { kind: 'id', id };
    return { kind: isUnread ? 'unreadable' : 'none' };
}

/* the size of the optional header of the x64 NT header at `ntAt`, or null */
function optionalSize(read: ReadImage, ntAt: number): number | null {
    const nt = read(ntAt, 24);
    const x64 =
        nt &&
        nt.length >= 24 &&
        nt.readUInt32LE(0) === 0x00004550 &&
        nt.readUInt16LE(4) === IMAGE_FILE_MACHINE_AMD64;
    if (!x64) return null;
    const size = nt.readUInt16LE(20);
    return size < 112 + 8 * (DEBUG_DIRECTORY + 1) || size > 4096 ? null : size;
}

/* the x64 optional header behind the DOS and NT headers, or null for anything else */
function optionalHeader(read: ReadImage): Buffer | null {
    const dos = read(0, 64);
    if (!dos || dos.length < 64 || dos[0] !== 0x4d || dos[1] !== 0x5a) return null;
    const ntAt = dos.readUInt32LE(0x3c);
    if (ntAt < 0x40 || ntAt > MAX_NT_OFFSET) return null;
    const optSize = optionalSize(read, ntAt);
    const opt = optSize === null ? null : read(ntAt + 24, optSize);
    const ok =
        opt &&
        optSize !== null &&
        opt.length >= optSize &&
        opt.readUInt16LE(0) === OPTIONAL_HEADER64_MAGIC;
    return ok ? opt : null;
}

function codeViewId(read: ReadImage, debug: Buffer): string | null {
    for (let at = 0; at + DEBUG_ENTRY_BYTES <= debug.length; at += DEBUG_ENTRY_BYTES) {
        if (debug.readUInt32LE(at + 12) !== IMAGE_DEBUG_TYPE_CODEVIEW) continue;
        const size = debug.readUInt32LE(at + 16);
        const rva = debug.readUInt32LE(at + 20);
        if (size < MIN_CODEVIEW_BYTES || size > MAX_CODEVIEW_BYTES || rva === 0) continue;
        const cv = read(rva, size);
        const id = cv && cv.length >= size ? parseRsds(cv)?.buildId : undefined;
        if (id !== undefined) return id;
    }
    return null;
}
