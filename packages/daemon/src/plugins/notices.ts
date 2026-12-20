import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { fileInside } from '../http/static-files.js';

/* the notices a plugin build copies beside its code (packages/sdk/build/build-plugin.mjs), read
 * only as the plugin's own file, never one a symlink in its folder leads to (security audit L6) */
const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

const noticesIn = (dir: string) => fileInside(dir, path.join(dir, NOTICES_FILE));

/** Whether the plugin in `dir` carries notices. An unreadable folder (EACCES) loses only its own
 * notices, said in the log, never the whole plugin list. */
export function hasNotices(id: string, dir: string, log: (line: string) => void): boolean {
    try {
        return noticesIn(dir) !== null;
    } catch (e) {
        /* Reported: the failure goes to the PC's log, naming the plugin; the listing then says
         * false, which Settings words as "no notices" (the listing's notices field has no third
         * state for "unreadable" yet) */
        log(
            `[plugins] ${id}: its notices can't be read (${e instanceof Error ? e.message : String(e)})`,
        );
        return false;
    }
}

/** The notices of the plugin in `dir` (null: no loaded plugin by that id), or 404. */
export function sendNotices(res: http.ServerResponse, dir: string | null): void {
    const file = dir === null ? null : noticesIn(dir);
    if (!file) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
    }
    res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache',
    });
    res.end(fs.readFileSync(file, 'utf8'));
}
