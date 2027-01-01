import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { LinuxResultSchema, type LinuxAsked, type LinuxResult } from '@mabelguide/sdk';
import { UPDATE_REQUESTS } from './linux-requests.js';
import { RESULT_FILE } from './linux-result.js';

/*
 * Mabel's end of the two files it shares with the updater on Linux, which runs outside its sandbox
 * (docs/specs/linux-install.md, LINUXINSTALL-65, 66 and 74): the request it makes, and the result it reads.
 */

const log = createDebug('mabel:updates');

/** Leaves the request, made anew when one is there: a tap after one nobody took starts the wait again. */
export function makeRequest(dir: string, asked: LinuxAsked): void {
    const file = path.join(dir, UPDATE_REQUESTS[asked]);
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, '', { flag: 'wx' });
}

/** Takes the switch's request back, when the updater hasn't taken it. A tap's stays. */
export const withdrawIdleRequest = (dir: string): void =>
    fs.rmSync(path.join(dir, UPDATE_REQUESTS.idle), { force: true });

/** Since when a request has been there, ms since the epoch; null when none is. */
export function requestSince(dir: string): number | null {
    const made = [UPDATE_REQUESTS.now, UPDATE_REQUESTS.idle]
        .map(name => fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false })?.mtimeMs)
        .filter(at => at !== undefined);
    return made.length === 0 ? null : Math.floor(Math.max(...made));
}

/** The updater's last word; null when there is none, or none this Mabel can read. */
export function readResult(updateDir: string): LinuxResult | null {
    try {
        const text = fs.readFileSync(path.join(updateDir, RESULT_FILE), 'utf8');
        return LinuxResultSchema.parse(JSON.parse(text));
    } catch (e) {
        /* Recovered: none yet, or a later updater's words: the page shows no answer, as it is told */
        log('no result to read: %O', e);
        return null;
    }
}
