import os from 'node:os';
import type { PluginManifest } from '@gameslate/sdk';
import { portIsFree } from '../config/running-copy.js';
import { gameFolderRoots, pluginFolderProblem } from '../game-folders/game-folders.js';
import { pcProblemOf } from './install-checks.js';
import { hiddenPresets } from './install-files.js';
import { settleAtStart } from './install-recovery.js';

/**
 * Which found plugins aren't loaded as GameSlate starts: the presets the player hid, and a plugin
 * whose unfinished install couldn't be settled (PLUGINS-34). An install that was loading a new
 * version when the last run ended is settled first; only the daemon installs, so no other command
 * settles one. It never stops the start, and a second GameSlate on the port settles nothing: the
 * first may be mid-install.
 */
export async function hiddenAtStart(
    command: string,
    start: { installedRoot: string; port: number },
    hidden: ReadonlySet<string>,
): Promise<ReturnType<typeof hiddenPresets>> {
    const unsettled =
        command === 'daemon'
            ? settleAtStart(start.installedRoot, { portFree: await portIsFree(start.port) })
                  .unsettled
            : new Set<string>();
    const hiddenPreset = hiddenPresets(start.installedRoot, hidden);
    return found => unsettled.has(found.manifest.id) || hiddenPreset(found);
}

/** What is this PC's, not the zip's (PLUGINS-38): the game folders it has and the contract it
 * speaks. Read at each update, for the folders may change. */
export const pcProblemHere =
    (say: (line: string) => void) =>
    (manifest: PluginManifest): string | null =>
        pcProblemOf(manifest, m => pluginFolderProblem(m, gameFolderRoots(os.homedir(), say)));
