import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { guard } from '@gameslate/sdk';

/*
 * The sha1 a plugin pins a game image by (SETTINGS-49), read as a stream: a PlayStation disc is
 * 700 MB, so the file is never held whole and the event loop runs between chunks.
 */

/** Bytes read per chunk. */
export const SHA1_CHUNK_BYTES = 1024 * 1024;

/** Turns a file's chunks into the bytes hashed (an N64 dump's byte order put right); `end`
 * throws when the file can't be hashed that way. */
export interface Sha1Transform {
    chunk(bytes: Uint8Array): Uint8Array;
    end(): void;
}

const AS_IS: Sha1Transform = { chunk: bytes => bytes, end: () => {} };

/** The sha1 of `filePath`'s bytes, through `transform`, read `chunkBytes` at a time; rejects,
 * naming the file, when it can't be read or `transform` refuses it. */
export async function fileSha1(
    filePath: string,
    transform: Sha1Transform = AS_IS,
    chunkBytes = SHA1_CHUNK_BYTES,
): Promise<string> {
    const hash = createHash('sha1');
    try {
        for await (const chunk of fs.createReadStream(filePath, { highWaterMark: chunkBytes })) {
            guard(chunk instanceof Uint8Array, 'read as text');
            hash.update(transform.chunk(chunk));
        }
        transform.end();
    } catch (e) {
        throw new Error(
            `${filePath} couldn't be hashed: ${e instanceof Error ? e.message : String(e)}`,
            { cause: e },
        );
    }
    return hash.digest('hex');
}
