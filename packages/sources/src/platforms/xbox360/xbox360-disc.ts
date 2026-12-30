import { findXdvdfsPartition, findXdvdfsRootFile, type ReadAt } from './xdvdfs.js';
import { readXex, XEX_HEADER_MAX_BYTES, xexHeaderBytes, type Xex } from './xex.js';
import { guard } from '@mabelguide/sdk';

/*
 * An Xbox 360 game disc image (`.iso`), as Xenia reads it: the game's executable, `default.xex`,
 * in the root of its XDVDFS volume, and what that executable's header says.
 */

const EXECUTABLE = 'default.xex';
/* the header's fixed fields: enough to read its size */
const XEX_HEAD_BYTES = 0x18;

/** An Xbox 360 build id: the title id and the disc's media id (`53450812.77A0CF1B`). Each disc
 * of a game has its own media id, and the disc's sha1 is pinned beside it. */
export const XBOX360_BUILD_ID = /^[0-9A-F]{8}\.[0-9A-F]{8}$/;

export function xbox360BuildId(xex: Xex): string {
    return `${xex.titleId}.${xex.mediaId}`;
}

/**
 * The executable an image's disc runs; null when the image isn't an Xbox disc (no XDVDFS volume).
 * Throws when it is one but its `default.xex` is missing or its header can't be read: an Xbox
 * disc that can't be named is said, not taken for no game.
 */
export function readXbox360Disc(readAt: ReadAt): Xex | null {
    const partition = findXdvdfsPartition(readAt);
    if (partition === null) return null;
    const file = findXdvdfsRootFile(readAt, partition, EXECUTABLE);
    guard(file, `an Xbox disc with no ${EXECUTABLE} in its root folder`);
    const size = xexHeaderBytes(readAt(file.offset, XEX_HEAD_BYTES));
    guard(size !== null, `an Xbox disc whose ${EXECUTABLE} isn't an XEX2 executable`);
    guard(
        /* below the fixed fields it can't be read, and readXex would answer "not an XEX" */
        size >= XEX_HEAD_BYTES && !(size > XEX_HEADER_MAX_BYTES) && !(size > file.size),
        `an Xbox disc whose ${EXECUTABLE} says its header is ${size} bytes long`,
    );
    return readXex(readAt(file.offset, size));
}
