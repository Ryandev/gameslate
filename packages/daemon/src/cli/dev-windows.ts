import path from 'node:path';
import type { KnownEntry } from '../install/known-plugins.js';
import type { WindowsProgram } from '../attach/windows-programs.js';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { currentOs } from '@gameslate/sources';
import { daemonPaths, type DaemonPaths } from '../config/daemon-paths.js';
import type { DaemonOptions } from '../daemon-options.js';
import type { LoadOptions } from '../plugins/loader.js';

/*
 * What the developer build for Windows PC games is given (docs/specs/windows-games.md, WINGAME-20):
 * its own list of programs, one plugin folder it treats as the pinned plugin, and its own config
 * folder. Only `tools/dev-windows-main.ts` makes one, from its command line; the shipped entry
 * (`cli/main.ts`) passes none, and nothing a player can set (an environment variable, a file in
 * the config folder) makes one. Nothing else about reading changes: the same identification, the
 * same question, the same read.
 */
export interface DevWindows {
    /** the list's source, in place of `windows-programs.json` */
    programs: readonly WindowsProgram[];
    /** the pinned check's source: the one plugin folder's manifest, in place of the release's index */
    known: readonly KnownEntry[];
    /** the one plugin's folder (its manifest.json is in it) */
    pluginFolder: string;
    /** where its settings and answers are kept, apart from the player's own */
    configDir: string;
    /** what it says when it starts: it is a developer build, not the player's */
    banner: string;
}

/** The paths this start runs on: the shipped ones, or the developer build's (its own config
 * folder, and only its one plugin folder: the presets, the player's installs and
 * `GAMESLATE_PLUGINS_DIR` are left out), saying it is a developer build. */
export function startPaths(dev?: DevWindows): DaemonPaths {
    const shipped = daemonPaths({
        env: process.env,
        home: os.homedir(),
        uid: process.getuid?.(),
        dirs: currentOs().dirs,
        here: path.dirname(fileURLToPath(import.meta.url)),
    });
    return devPaths(shipped, dev);
}

/** `shipped`, or the developer build's version of it, which says it is one. */
export function devPaths(shipped: DaemonPaths, dev?: DevWindows): DaemonPaths {
    if (dev === undefined) return shipped;
    console.warn(dev.banner);
    return { ...shipped, configDir: dev.configDir, pluginDirs: [path.dirname(dev.pluginFolder)] };
}

/** What a plugin load changes for the developer build: the folder's manifest is the pin, and
 * only that folder loads. Nothing for the shipped build. */
export const devLoad = (dev?: DevWindows): Pick<LoadOptions, 'known' | 'only'> =>
    dev === undefined ? {} : { known: dev.known, only: dev.pluginFolder };

/** "Let other devices connect" as this start has it: the developer build never lets them. */
export const networkOf = (
    saved: boolean,
    fixed: boolean,
    dev?: DevWindows,
): DaemonOptions['network'] =>
    dev === undefined ? { saved, fixed } : { saved: false, fixed: false, loopbackOnly: true };
