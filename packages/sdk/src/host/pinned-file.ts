import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** How a file's bytes are read: a test hands its own, to count the reads and to change the file in one. */
export type ReadFile = (file: string) => Uint8Array;

/** A code file's bytes, or why it can't be trusted (missing, or not the file the manifest
 * hashed). The bytes are read once and hashed as read: they are the bytes to run (GAMECODE-10). */
export function pinnedFile(
    dir: string,
    code: { file: string; sha256: string },
    readFile: ReadFile = fs.readFileSync,
): Uint8Array<ArrayBuffer> | string {
    const file = path.join(dir, code.file);
    if (!fs.existsSync(file)) return `code file ${code.file} is missing`;
    const bytes = new Uint8Array(readFile(file));
    const sha = createHash('sha256').update(bytes).digest('hex');
    return sha === code.sha256 ? bytes : `${code.file} doesn't match its hash`;
}

/* The text of a code file whose bytes were hashed: the bytes that run are the bytes that were
 * hashed (WINGAME-02), never a second read of the file. */
export const textOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString('utf8');
