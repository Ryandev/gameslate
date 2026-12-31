import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { liveFileFor, type PluginManifest } from '@mabelguide/sdk';
import { checkGamesOneByOne, type InspectOptions } from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';
import { inspectForInstall, type LoadOptions } from './loader.js';

export type InstallCheckOptions = InspectOptions &
    Pick<LoadOptions, 'gameFolders'> & {
        /** gives the daemon the loop between two games (a test counts the pages answered) */
        yieldToLoop?: () => Promise<void>;
    };

const yieldToEventLoop = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/**
 * For the installer: why the plugin can't run, or null (GAMECODE-22). Opens each game of its
 * manifest in turn under one time limit, stops at the first refused and names it, and lets the
 * daemon answer its pages between two games. A game whose file was already checked for an earlier
 * game is answered from that check: a plugin of one file is loaded once, as before.
 */
export async function inspectGamesForInstall(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
    opts: InstallCheckOptions,
): Promise<string | null> {
    const answered = new Map<string, string | null>();
    const refused = await checkGamesOneByOne({
        games: manifest.games.map(g => g.id),
        now: opts.now ?? monotonicMs,
        yieldToLoop: opts.yieldToLoop ?? yieldToEventLoop,
        openGame: game => {
            const { sha256 } = liveFileFor(manifest, game);
            if (!answered.has(sha256)) {
                answered.set(sha256, inspectForInstall(quickJs, dir, manifest, opts));
            }
            return answered.get(sha256) ?? null;
        },
    });
    return refused === null ? null : `${refused.game}: ${refused.problem}`;
}
