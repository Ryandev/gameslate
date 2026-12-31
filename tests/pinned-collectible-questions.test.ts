import fs from 'node:fs';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';
import { inspectPlugin, loadQuickJs, readPluginManifest } from '@mabelguide/sdk/host';
import { describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from '../packages/web/src/ai/chat-chips.js';
import { EVERYTHING_SCOPE } from '../packages/web/src/spoilers/spoiler-scope.js';
import { oneLayerMap, pin, state } from '../packages/web/src/testing/fixtures.js';

/*
 * Chat's question about each list of every released game (CHAT-38), with a pin of it on the map.
 * Gated on the plugins `yarn build` fetched into dist/plugins: without them it says so and skips.
 */

const PLUGINS_DIR = path.resolve('dist/plugins');
const built = fs.existsSync(PLUGINS_DIR) && fs.readdirSync(PLUGINS_DIR).length > 0;
/* one sentence: nothing in it ends one but the question mark, and no count or note in brackets */
const ONE_SENTENCE = /^Any [^.?!:()]+ left here\?$/;

/* loaded on a clock that stands still: no load budget is under test */
async function pinnedPacks() {
    const quickJs = await loadQuickJs();
    return fs.readdirSync(PLUGINS_DIR).flatMap(name => {
        const dir = path.join(PLUGINS_DIR, name);
        const read = readPluginManifest(dir);
        guard('manifest' in read, `${name}: its manifest can't be read`);
        const plugin = inspectPlugin(quickJs, dir, read.manifest, {
            coreVersion: 'dev',
            log: () => {},
            now: () => 0,
        });
        guard(typeof plugin !== 'string', () => `${name}: ${JSON.stringify(plugin)}`);
        return plugin.live.packs;
    });
}

describe('the lists of the pinned games', () => {
    if (!built) console.warn(`SKIPPED: no built plugins in ${PLUGINS_DIR}: run yarn build first`);

    it.skipIf(!built)(
        'CHAT-38: each is asked of in one plain sentence',
        async () => {
            const packs = await pinnedPacks();
            const asked = packs.flatMap(pack =>
                pack.catalogue.collectibles.map(set => {
                    const chips = buildContextualChatPrompts({
                        pack: {
                            ...pack,
                            catalogue: { ...pack.catalogue, chips: [], collectibles: [set] },
                        },
                        manifest: {
                            schemaVersion: 1,
                            gameId: pack.id,
                            requiresStateSchema: 2,
                            title: pack.title,
                            capabilities: [],
                            items: {},
                            locations: {
                                temple: {
                                    name: 'Temple',
                                    map: oneLayerMap([pin('one', { label: set.noun })]),
                                },
                            },
                        },
                        state: state(),
                        chatCount: 0,
                        currentTier: 1,
                        categoryShown: () => true,
                        spoilers: EVERYTHING_SCOPE,
                    });
                    const label = chips.find(c => c.id === `collectible-${set.id}`)?.label;
                    return { list: `${pack.id}: ${set.title}`, label };
                }),
            );
            expect(asked.length).toBeGreaterThan(0);
            expect(asked.filter(a => !ONE_SENTENCE.test(a.label ?? ''))).toEqual([]);
        },
        120_000,
    );
});
