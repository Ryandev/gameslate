import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { PluginManifest } from '@mabelguide/sdk';
import {
    checkGamesOneByOne,
    type InspectedPlugin,
    type InspectOptions,
} from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';
import { startForInstall, type LoadOptions } from './loader.js';

export type InstallCheckOptions = InspectOptions &
    Pick<LoadOptions, 'gameFolders'> & {
        /** gives the daemon the loop between two games (a test counts the pages answered) */
        yieldToLoop?: () => Promise<void>;
    };

const yieldToEventLoop = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/**
 * For the installer: why the plugin can't run, or null (GAMECODE-22). Opens each game of its
 * manifest in turn under one time limit, stops at the first refused and names it, and lets the
 * daemon answer its pages between two games. A plugin of one file is loaded once, as before, and
 * answers every game from that load; a plugin by game opens each game's own file in turn.
 */
export async function inspectGamesForInstall(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
    opts: InstallCheckOptions,
): Promise<string | null> {
    let started: InspectedPlugin | string | undefined;
    const start = () => (started ??= startForInstall(quickJs, dir, manifest, opts));
    try {
        const refused = await checkGamesOneByOne({
            games: manifest.games.map(g => g.id),
            now: opts.now ?? monotonicMs,
            yieldToLoop: opts.yieldToLoop ?? yieldToEventLoop,
            openGame: game => {
                const loaded = start();
                if (typeof loaded === 'string') return loaded;
                if (!loaded.byGame) return null;
                const opened = loaded.byGame.games.open(game);
                return typeof opened === 'string' ? opened : null;
            },
        });
        return refused === null ? null : `${refused.game}: ${refused.problem}`;
    } finally {
        if (started !== undefined && typeof started !== 'string') started.dispose();
    }
}
