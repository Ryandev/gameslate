import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCatalogue, type SupportCodeContext } from '@gameslate/sdk';
import { verifyOrWriteSupportDocs } from '@gameslate/sdk/host';
import { describe, expect, it } from 'vitest';
import { findPack, packs } from './index.js';
import pdLive from './plugins/perfect-dark/live.js';
import sohAssets from './plugins/shipofharkinian/assets.js';
import sohLive from './plugins/shipofharkinian/live.js';
import ts2Live from './plugins/timesplitters-2/live.js';

describe('pack contract', () => {
    it.each(packs.map(p => [p.id, p] as const))('%s catalogue is consistent', (_id, pack) => {
        expect(checkCatalogue(pack.catalogue)).toEqual([]);
    });

    it('pack ids are unique and findable', () => {
        const ids = packs.map(p => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(findPack(id)?.id).toBe(id);
        expect(findPack('no-such-game')).toBeUndefined();
        expect(findPack(null)).toBeUndefined();
    });
});

describe('inventory grids', () => {
    /* Regression: Doom's keycards and skull keys were all "Blue", "Yellow", "Red". */
    it.each(packs.map(p => [p.id, p] as const))(
        '%s: every slot in a grid reads differently',
        (_id, pack) => {
            const items = new Map(pack.catalogue.items.map(i => [i.id, i]));
            for (const layout of pack.catalogue.inventoryLayouts) {
                if (layout.kind !== 'slotGrid') continue;
                const names = layout.slots.map(
                    id => items.get(id)?.short ?? items.get(id)?.label ?? id,
                );
                expect(
                    names.filter((n, i) => names.indexOf(n) !== i),
                    `${layout.id}`,
                ).toEqual([]);
            }
        },
    );
});

describe('per-game README support specs and games/README.md table', () => {
    it('validates every games/<id>/README.md against its pack, sources, extractor, and games/README.md', () => {
        const gamesDir = path.dirname(fileURLToPath(import.meta.url));
        const allSources = [...sohLive.sources, ...pdLive.sources, ...ts2Live.sources];
        const codeByGame = new Map<string, SupportCodeContext>(
            packs.map(pack => [
                pack.id,
                {
                    pack,
                    sources: allSources.filter(s => s.gameId === pack.id),
                    hasAssetExtractor: sohAssets.extractors.has(pack.id),
                    hasTimelines: Boolean(pack.ui?.timelines),
                },
            ]),
        );
        const { problems } = verifyOrWriteSupportDocs({
            gamesDir,
            topReadmePath: path.join(gamesDir, 'README.md'),
            expectedGameIds: packs.map(p => p.id),
            codeByGame,
        });
        expect(problems).toEqual([]);
    });
});
