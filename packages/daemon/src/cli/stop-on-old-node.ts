import fs from 'node:fs';
import { NO_RESTART_EXIT, oldNodeLine } from './node-floor.js';

/*
 * Stops Mabel on a Node too old for it, as this file is loaded: run-cli.ts imports it before anything else,
 * so nothing of Mabel has run that could fail first (PLUGINLOAD-41). `run` only says it: a player's game always
 * starts, and unread-run.ts starts it unread.
 */
const args = process.argv.slice(2);
const line = oldNodeLine(process.versions.node, args);
if (line !== null) {
    try {
        /* how many bytes went out: one short line, whole or not at all */
        void fs.writeSync(process.stderr.fd, `${line}\n`);
    } catch {
        /* Recovered: a full disk under the launcher's log, or nobody reading it. There is nowhere else to say
         * it, and neither the game's start nor the exit code may hang on a line */
    }
    if (args[0] !== 'run') process.exit(NO_RESTART_EXIT);
}
