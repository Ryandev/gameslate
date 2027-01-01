import { liveFileFor, type PluginManifest } from '@mabelguide/sdk';

/* What the engine opener keeps things by (engine-opener.ts). */

/** How long a sandbox stays open after its last session ends, or after the last ask for it that made
 * no session. **The lead's proposal (PLUGINLOAD-11): the maintainer chooses it.** */
export const CLOSE_AFTER_MS = 30_000;

/* a plugin's id and file: what failures are kept by; for a plugin by game the game's own id and file,
 * and with no game, every file of the plugin: what its limits are kept by (GAMECODE-18) */
export const keyOf = (manifest: PluginManifest, gameId: string | undefined) =>
    gameId === undefined
        ? `${manifest.id}@${[...new Set(manifest.games.map(g => liveFileFor(manifest, g.id).sha256))].sort().join('+')}`
        : `${manifest.id}@${gameId}@${liveFileFor(manifest, gameId).sha256}`;

/* What an open sandbox is kept by: a plugin with one file by its id, a plugin by game by its id and
 * the game, so each game has an engine of its own; its limits are still the plugin's (GAMECODE-18), and
 * at most two of its games are open (GAMECODE-19). */
export const entryKey = (pluginId: string, gameId: string | undefined) =>
    gameId === undefined ? pluginId : `${pluginId}\0${gameId}`;
