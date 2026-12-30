import fs from 'node:fs';
import path from 'node:path';
import { LocalManifestSchema } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { FIXTURE, SKIP_REAL, openFreedoom, staleBuild } from '../testing/freedoom-extraction.js';
import { MemoryAssetStore } from './store.js';

describe.skipIf(SKIP_REAL)('the real Doom extractor in memory: the whole run', () => {
    it('DEMO-51: Freedoom 1 asked for one level builds its part and the three it waits on (the pictures, the bestiary, the atlas) and no other level, with the same files that level has in a whole run', async () => {
        expect(staleBuild()).toBeNull();
        const asked = new MemoryAssetStore();
        const session = await openFreedoom('doom', asked);
        const level = session.assets.filter(a => a.locations?.includes('freedoom1.e1m5'));
        /* the plugin names the place its part builds (0.10.16), as the demo asks for it */
        expect(level.map(a => a.id)).toEqual(['freedoom1.e1m5']);
        expect(session.assets).toHaveLength(39);
        session.build(level);
        expect(session.result).toMatchObject({ built: 4, failed: [] });
        session.close();
        expect(
            Object.keys(
                LocalManifestSchema.parse(JSON.parse(asked.readText('manifest.json') ?? ''))
                    .locations,
            ),
        ).toEqual(['freedoom1.e1m5']);
        expect(asked.list('maps').filter(f => f.endsWith('.svg'))).toEqual(['freedoom1.e1m5.svg']);
        const whole = new MemoryAssetStore();
        const all = await openFreedoom('doom', whole);
        all.build(all.assets);
        all.close();
        /* what DEMO-07's test held of the whole run before it built one map only (#415): no map
         * fails, and each map the plugin names is in the run's manifest and the fixture's first
         * one is what it was */
        expect(all.result.failed).toEqual([]);
        const wholeLocations = LocalManifestSchema.parse(
            JSON.parse(whole.readText('manifest.json') ?? ''),
        ).locations;
        const named = new Set(all.assets.flatMap(a => a.locations ?? []));
        expect(named.size).toBeGreaterThan(1);
        expect(Object.keys(wholeLocations).sort()).toEqual([...named].sort());
        expect(wholeLocations['freedoom1.e1m1']).toEqual(
            LocalManifestSchema.parse(
                JSON.parse(fs.readFileSync(path.join(FIXTURE, 'manifest.json'), 'utf8')),
            ).locations['freedoom1.e1m1'],
        );
        expect(whole.readText('navs/freedoom1.e1m1.json')).toBe(
            fs.readFileSync(path.join(FIXTURE, 'navs/freedoom1.e1m1.json'), 'utf8'),
        );
        for (const f of ['maps/freedoom1.e1m5.svg', 'navs/freedoom1.e1m5.json']) {
            expect(asked.readText(f)).toBe(whole.readText(f));
        }
    }, 1_200_000);
});
