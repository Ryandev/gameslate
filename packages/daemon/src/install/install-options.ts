import type { PluginManifest } from '@mabelguide/sdk';
import type { FileGrants } from '../plugins/file-grants.js';
import type { FetchFn } from './fetch-plugin.js';
import type * as known from './known-plugins.js';

export interface InstallerOptions {
    /** the install folder (layout in installer.ts) */
    root: string;
    /** the data folder's `plugins`, where a Linux update keeps copies with no install record. The
     * daemon can't write there (the unit's sandbox), so a removed copy is hidden, not deleted
     * (PLUGINS-92) */
    keptDir?: string;
    fetch: FetchFn;
    now: () => number;
    /** the checks the loader runs on a plugin folder: why it can't load, or null. It runs the
     * plugin's code, so it may throw: that is a failed check (PLUGINS-35). It may answer later,
     * game by game, so the daemon answers its pages meanwhile (GAMECODE-22) */
    inspect: (dir: string, manifest: PluginManifest) => string | null | Promise<string | null>;
    /** why this PC can't take a manifest, whatever the zip's bytes (a game folder it lacks, a
     * contract this core doesn't speak): such a version isn't recorded as a bad zip (PLUGINS-38) */
    pcProblem?: (manifest: PluginManifest) => string | null;
    /** the plugins loaded now */
    loaded: () => ReadonlyArray<{ manifest: PluginManifest; dir: string }>;
    /** whether one of these games is running */
    isRunning: (gameIds: readonly string[]) => boolean;
    /** reloads the plugin folders after a change */
    reload: () => Promise<void>;
    /** the plugins that stay at this Mabel's pin: none asked at its link, a newer pin installs
     * by itself when it asks for nothing new (PLUGINS-102). None when left out */
    heldWithMabel?: (id: string) => boolean;
    /** the one Updates switch, read each time a waiting update could install by itself
     * (PLUGINS-100: off means off). An explicit press never reads it. On when left out */
    updatesOn?: () => boolean;
    /** forgets the player's Allows to read these builds of a plugin, when another version of it is
     * installed and no longer lists them, or lists them as another kind (SETTINGS-906). Throws why
     * not, and the version is then not installed. Nothing forgotten when left out */
    forgetBuildAllows?: (
        pluginId: string,
        builds: ReadonlyArray<{ gameId: string; buildId: string }>,
    ) => void;
    /** the files the player let each plugin read: an update asks for those it adds, and an
     * install or update the player confirmed accepts its own (FILES-07, 10) */
    fileGrants: Pick<
        FileGrants,
        | 'findUnaccepted'
        | 'getUnaccepted'
        | 'getAsked'
        | 'acceptAll'
        | 'accept'
        | 'forget'
        | 'problem'
    >;
    /** the core's index of known plugins; tests pass their own */
    known?: readonly known.KnownEntry[];
}
