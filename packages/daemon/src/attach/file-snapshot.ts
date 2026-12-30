import fs from 'node:fs';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';
import { writePrivateFileOrThrow } from '../config/boundaries.js';

/*
 * A change that takes several steps over several files either holds whole or changes nothing
 * (docs/specs/settings.md, SETTINGS-284): the files are copied before it starts, and a step that
 * fails puts every one of them back as it was, an absent one absent again.
 */

const isMissing = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'ENOENT';

/** Copies `names` (files in `dir`) now; the returned function puts them back, and throws if it can't. */
export function snapshotFiles(dir: string, names: readonly string[]): () => void {
    const before = names.map(name => {
        const file = path.join(dir, name);
        return { file, text: readOrNull(file) };
    });
    /* Every file is tried, only those whose bytes differ are written, and the ones that could not be
     * put back are named at the end (not their paths: those can hold a user name). One that fails
     * never keeps a later one from being put back. */
    return () => {
        const failed: string[] = [];
        for (const { file, text } of before) {
            try {
                restoreOne(dir, file, text);
            } catch (e) {
                /* Reported: named in the error thrown below, once every file has been tried */
                void e;
                failed.push(path.basename(file));
            }
        }
        guard(failed.length === 0, () => `could not be put back: ${failed.join(', ')}`);
    };
}

/* the file's bytes, or null for a file that isn't there */
function readOrNull(file: string): Buffer | null {
    try {
        return fs.readFileSync(file);
    } catch (e) {
        /* Recovered: a file not there yet is put back as not there */
        if (isMissing(e)) return null;
        throw e;
    }
}

function restoreOne(dir: string, file: string, text: Buffer | null): void {
    const now = readOrNull(file);
    if (now === null ? text === null : text !== null && now.equals(text)) return;
    if (text === null) {
        fs.rmSync(file, { force: true });
    } else {
        writePrivateFileOrThrow(dir, `${file}.tmp`, text);
        fs.renameSync(`${file}.tmp`, file);
    }
}
