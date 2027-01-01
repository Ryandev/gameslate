import { guardNotNull } from '../guard.js';
import type { PluginManifest } from './manifest-schema.js';

/**
 * The file that runs for a game, with the hash the manifest pins for it (GAMECODE-02). Every check
 * of reviewed or pinned code asks this, never `manifest.code` itself: a plugin may give each game
 * a file of its own, and one place knows which (`tests/live-file-scan.test.ts` fails on a read of
 * `manifest.code` anywhere else). A game with a `live` runs that file (GAMECODE-01); any other
 * runs the plugin's one file, so `gameId` changes the answer only for a plugin by game.
 */
export function liveFileFor(
    manifest: Pick<PluginManifest, 'code'> & { games?: ReadonlyArray<GameLive> },
    gameId: string,
): { file: string; sha256: string } {
    const live = manifest.games?.find(g => g.id === gameId)?.live;
    if (live) return { file: live.file, sha256: live.sha256 };
    guardNotNull(manifest.code, `${gameId} has no live file, and the plugin has no code`);
    return { file: manifest.code.file, sha256: manifest.code.sha256 };
}

/** Whether the plugin has a file for each game and none for the plugin (a plugin by game): such a
 * plugin is opened a game at a time (GAMECODE-19). */
export const isPluginByGame = (manifest: Pick<PluginManifest, 'code'>): boolean =>
    manifest.code === undefined;

type GameLive = { id: string; live?: { file: string; sha256: string } | undefined };
