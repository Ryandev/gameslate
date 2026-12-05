import fs from 'node:fs';
import path from 'node:path';

/**
 * rsync argument lists that copy each plugin built here to the PC, one folder at a time.
 * A plugin installed on the PC but not built here (n64 before its release is pinned in
 * plugins.lock.json) is left alone: one rsync --delete over the whole folder removed it on every
 * deploy (2026-12-01).
 * @param {string} distPlugins the local dist/plugins folder
 * @param {string} remote e.g. gamer@host:~/.local/share/gameslate/plugins
 * @returns {string[][]}
 */
export function pluginRsyncs(distPlugins, remote) {
    return fs
        .readdirSync(distPlugins, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => [
            '-az',
            '--delete',
            `${path.join(distPlugins, entry.name)}/`,
            `${remote}/${entry.name}/`,
        ]);
}
