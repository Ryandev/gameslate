import type { PluginManifest } from './manifest.js';

/**
 * The file that runs for a game, with the hash the manifest pins for it (GAMECODE-02). Every check
 * of reviewed or pinned code asks this, never `manifest.code` itself: when a plugin may give each
 * game a file of its own, one place changes and no check goes on reading a file nobody runs
 * (`tests/live-file-scan.test.ts` fails on a read of `manifest.code` anywhere else). A manifest
 * has one file for all its games today, so `gameId` doesn't change the answer yet; it is taken so
 * every caller already says which game it asks about.
 */
export function liveFileFor(
    manifest: Pick<PluginManifest, 'code'>,
    _gameId: string,
): { file: string; sha256: string } {
    return { file: manifest.code.file, sha256: manifest.code.sha256 };
}
