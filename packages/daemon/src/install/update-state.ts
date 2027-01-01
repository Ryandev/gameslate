import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { z } from 'zod';
import { replaceFile } from '../config/replace-file.js';
import { CHECK_FAILURE_KINDS } from './update-check.js';

/*
 * When the plugins' daily update check last ran and how it ended (PLUGINS-100): times and one of
 * the core's kinds of failure, in a file of its own beside `installed.json`. Never a field of a
 * file an older Mabel reads strictly (security-design.md, "A file an older Mabel reads"). Never
 * sent anywhere.
 */

const debug = createDebug('mabel:install');

export const UPDATE_STATE_FILE = 'plugin-update-state.json';

const UpdateStateSchema = z.object({
    /** when the last check ended, whatever its outcome: what `listCheckDue` reads */
    lastCheckAt: z.number().nullable(),
    /** when a check last ended with every plugin read */
    lastSuccessAt: z.number().nullable(),
    /** how the last check failed, or null when it did not */
    lastFailure: z.enum(CHECK_FAILURE_KINDS).nullable(),
});
export type UpdateState = z.infer<typeof UpdateStateSchema>;

export const NEVER_CHECKED: UpdateState = {
    lastCheckAt: null,
    lastSuccessAt: null,
    lastFailure: null,
};

/** The saved record. None yet is expected. A file that can't be read holds nothing but times, so
 * it reads as never checked (a check is then due, and rewrites it). */
export function readUpdateState(root: string): UpdateState {
    const file = path.join(root, UPDATE_STATE_FILE);
    if (!fs.existsSync(file)) return NEVER_CHECKED;
    try {
        return UpdateStateSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
        /* Recovered: the file holds only times, so an unreadable one is a check never made, and
         * the next check writes it again */
        debug('%s is unreadable, read as never checked: %s', file, String(e));
        return NEVER_CHECKED;
    }
}

export function writeUpdateState(root: string, state: UpdateState): void {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, UPDATE_STATE_FILE);
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    replaceFile(temp, file);
}
