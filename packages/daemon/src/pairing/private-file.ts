import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from '../config/replace-file.js';

/** Writes `file` for the player alone (0600), whole or not at all: a new file moved into place, as the
 * certificates are. One that can't be put there throws, and leaves the old one as it was. */
export function writePrivateJson(file: string, value: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const fresh = `${file}.${process.pid}.new`;
    fs.writeFileSync(fresh, JSON.stringify(value, null, 2), { mode: 0o600 });
    try {
        replaceFile(fresh, file);
    } catch (e) {
        /* no copy left beside the file it couldn't replace */
        fs.rmSync(fresh, { force: true });
        throw e;
    }
}
