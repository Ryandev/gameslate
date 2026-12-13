import { fileSha1, type Sha1Transform } from '../common/file-sha1.js';
import { romWordOrder, wordsToBigEndian } from './n64.js';

/*
 * An N64 ROM's sha1 as plugins pin it (SETTINGS-49): of its big-endian (.z64) bytes, whichever
 * order the player's dump is in (.v64, .n64), so one pin covers every dump of the same ROM, and
 * it is the sha1 No-Intro and TASVideos give.
 */

const WORD_BYTES = 4;

/* Puts each whole word in big-endian order, keeping a split word's bytes for the next chunk. */
function bigEndianWords(): Sha1Transform {
    let order: readonly number[] | null = null;
    let carry = new Uint8Array(0);
    return {
        chunk(bytes) {
            const joined = carry.length ? concat(carry, bytes) : bytes;
            const whole = joined.length - (joined.length % WORD_BYTES);
            carry = joined.slice(whole);
            if (whole === 0) return new Uint8Array(0);
            order ??= romWordOrder(joined);
            if (!order) throw new Error("it isn't an N64 ROM (no ROM header in any byte order)");
            return wordsToBigEndian(joined.subarray(0, whole), order);
        },
        end() {
            if (!order) throw new Error("it isn't an N64 ROM (shorter than a header)");
            if (carry.length)
                throw new Error(`it isn't a whole number of ${WORD_BYTES}-byte words`);
        },
    };
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
}

/** The sha1 of the ROM at `filePath` in big-endian byte order; rejects, naming the file, when it
 * can't be read or isn't a ROM. */
export const n64RomSha1 = (filePath: string, chunkBytes?: number): Promise<string> =>
    fileSha1(filePath, bigEndianWords(), chunkBytes);
