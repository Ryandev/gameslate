import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { z } from 'zod';
import { PluginIdSchema } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';

/*
 * The plugins the player installed themselves (they pressed Add, Install or Update) whose first
 * update check has not been made yet: that check takes the newest version at once, for they have
 * just said yes to this plugin (PLUGINS-98). A file of its own beside `installed.json`, never a
 * field of it (security-design.md, "A file an older Mabel reads"). Times only; never sent anywhere.
 */

const debug = createDebug('mabel:install');

export const PLAYER_INSTALLS_FILE = 'plugin-player-installs.json';

const PlayerInstallsSchema = z.object({
    /** plugin id → when the player installed it */
    installedAt: z.record(PluginIdSchema, z.number()),
});
type PlayerInstalls = z.infer<typeof PlayerInstallsSchema>;

const NONE: PlayerInstalls = { installedAt: {} };

/** The saved record. None yet is expected. One that can't be read holds nothing but times, so it
 * reads as none: the next check of such a plugin then waits its day, the safe side. */
function readPlayerInstalls(root: string): PlayerInstalls {
    const file = path.join(root, PLAYER_INSTALLS_FILE);
    if (!fs.existsSync(file)) return NONE;
    try {
        return PlayerInstallsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
        /* Recovered: the file holds only times; read as none, an update waits its day, and the
         * next install by the player writes it again */
        debug('%s is unreadable, read as none: %s', file, String(e));
        return NONE;
    }
}

function writePlayerInstalls(root: string, state: PlayerInstalls): void {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, PLAYER_INSTALLS_FILE);
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    replaceFile(temp, file);
}

export const wasInstalledByPlayer = (root: string, id: string): boolean =>
    Object.hasOwn(readPlayerInstalls(root).installedAt, id);

export function markInstalledByPlayer(root: string, id: string, at: number): void {
    const { installedAt } = readPlayerInstalls(root);
    writePlayerInstalls(root, { installedAt: { ...installedAt, [id]: at } });
}

/** The plugin's first check has been made, or it was removed. */
export function clearInstalledByPlayer(root: string, id: string): void {
    const { installedAt } = readPlayerInstalls(root);
    if (!Object.hasOwn(installedAt, id)) return;
    const { [id]: _done, ...rest } = installedAt;
    writePlayerInstalls(root, { installedAt: rest });
}
