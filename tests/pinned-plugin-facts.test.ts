import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SOURCE_FACTS_LIMITS } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { gameFolderRoots } from '../packages/daemon/src/game-folders/game-folders.js';
import { loadPlugins } from '../packages/daemon/src/plugins/loader.js';

/*
 * The plugin facts limits, over the released plugins `yarn build` fetched into dist/plugins: each loads
 * through the real describe path (which checks the facts' limits), and what each limit holds
 * is measured, so a limit near its most shows here before a plugin is refused for it. Gated on
 * the built folders: without them it says so and skips.
 */

const PLUGINS_DIR = path.resolve('dist/plugins');
const built = fs.existsSync(PLUGINS_DIR) && fs.readdirSync(PLUGINS_DIR).length > 0;
const chars = (text: string) => Array.from(text).length;
const most = (numbers: readonly number[]) => Math.max(0, ...numbers);

describe('the pinned plugins stay within the facts limits', () => {
    if (!built) console.warn(`SKIPPED: no built plugins in ${PLUGINS_DIR}: run yarn build first`);

    it.skipIf(!built)(
        'every pinned plugin loads, and the most found for each limit is below it',
        async () => {
            const loaded = await loadPlugins([PLUGINS_DIR], {
                coreVersion: 'dev',
                log: () => {},
                gameFolders: gameFolderRoots(os.homedir(), () => {}),
            });
            expect(loaded.refused).toEqual([]);
            expect(loaded.plugins.length).toBeGreaterThan(0);

            const perPlugin = loaded.plugins.map(({ manifest }) => {
                const sources = loaded.sources.filter(s => s.pluginId === manifest.id);
                const perGame = new Map<string, number>();
                for (const s of sources) perGame.set(s.gameId, (perGame.get(s.gameId) ?? 0) + 1);
                const refusals = sources.flatMap(s => s.unsupportedExecutables ?? []);
                return {
                    id: manifest.id,
                    gamesPerPlugin: perGame.size,
                    sourcesPerGame: most([...perGame.values()]),
                    unsupportedExecutablesPerSource: most(
                        sources.map(s => s.unsupportedExecutables?.length ?? 0),
                    ),
                    hintsPerSource: most(sources.map(s => s.executableHints.length)),
                    buildsPerSource: most(sources.map(s => s.supportedBuildIds.size)),
                    programChars: most([
                        ...sources.flatMap(s => s.executableHints.map(chars)),
                        ...refusals.map(r => chars(r.executable)),
                    ]),
                    reasonChars: most(refusals.map(r => chars(r.reason))),
                };
            });
            console.warn(`facts maxima by plugin:\n${JSON.stringify(perPlugin, null, 1)}`);
            for (const plugin of perPlugin)
                for (const key of Object.keys(
                    SOURCE_FACTS_LIMITS,
                ) as (keyof typeof SOURCE_FACTS_LIMITS)[])
                    expect(plugin[key], `${plugin.id} ${key}`).toBeLessThanOrEqual(
                        SOURCE_FACTS_LIMITS[key],
                    );
        },
        120_000,
    );
});
