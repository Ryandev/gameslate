import fs from 'node:fs';
import path from 'node:path';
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
        try {
            return { file, text: fs.readFileSync(file) };
        } catch (e) {
            /* Recovered: a file not there yet is put back as not there */
            if (isMissing(e)) return { file, text: null };
            throw e;
        }
    });
    return () => {
        for (const { file, text } of before) {
            if (text === null) {
                fs.rmSync(file, { force: true });
            } else {
                writePrivateFileOrThrow(dir, `${file}.tmp`, text);
                fs.renameSync(`${file}.tmp`, file);
            }
        }
    };
}
