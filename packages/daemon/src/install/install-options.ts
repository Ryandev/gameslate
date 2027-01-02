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
    /** whether the last reload's open of this plugin failed as a thread, not by what its code said: a version
     * that wasn't loaded for that is not marked as a bad zip (PLUGINLOAD-46). None failed when left out */
    openFailed?: (id: string) => boolean;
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
    /** keeps the player's Allows to read a plugin's games only for these builds, those the version in
     * use and the one installed both list as the same kind, and forgets the rest (SETTINGS-906).
     * Asked once the new version has loaded, just before its record is written (a version refused
     * costs no Allow). Throws why not: the install is then refused and the version in use put back.
     * Nothing forgotten when left out */
    keepBuildAllows?: (
        pluginId: string,
        kept: ReadonlyArray<{ gameId: string; buildId: string }>,
    ) => void;
    /** throws why not while the Allows' file can't be read or written: asked before the version
     * goes in, so what is kept or forgotten after it has a file to work on (SETTINGS-906) */
    checkBuildAllows?: () => void;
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
