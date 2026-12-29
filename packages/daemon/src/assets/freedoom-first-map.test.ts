import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalManifestSchema } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import {
    FIXTURE,
    PLUGIN,
    REQUIRED,
    SKIP_REAL,
    WAD,
    openFreedoom,
    staleBuild,
} from '../testing/freedoom-extraction.js';
import { FsAssetStore, MemoryAssetStore } from './store.js';

describe.runIf(REQUIRED)('the real Doom extractor check is required', () => {
    it('DEMO-57: with the check required, Freedoom 1 and the built plugin are there, not skipped', () => {
        expect(WAD, 'GAMESLATE_FREEDOOM1_WAD is not set').toBeTruthy();
        expect(fs.existsSync(WAD ?? ''), `${WAD} is not there`).toBe(true);
        expect(fs.existsSync(PLUGIN), 'dist/plugins/idtech1 is not built: run yarn build').toBe(
            true,
        );
    });
});

describe.skipIf(SKIP_REAL)('the real Doom extractor in memory: the first map', () => {
    it("DEMO-07: Freedoom 1 through the plugin built by `yarn build` gives in memory the files it gives on disk for its first map, and the committed fixture's route graph and place", async () => {
        expect(staleBuild()).toBeNull();
        /* only E1M1, the map the fixture holds: a whole run took 160 s alone and 500 s loaded */
        const buildE1m1 = async (store: MemoryAssetStore | FsAssetStore) => {
            const session = await openFreedoom('doom', store);
            session.build(session.assets.filter(a => a.locations?.includes('freedoom1.e1m1')));
            session.close();
            return session.result;
        };
        const store = new MemoryAssetStore();
        expect(await buildE1m1(store)).toMatchObject({ failed: [] });
        const text = (f: string) => store.readText(f);
        expect(text('navs/freedoom1.e1m1.json')).toBe(
            fs.readFileSync(path.join(FIXTURE, 'navs/freedoom1.e1m1.json'), 'utf8'),
        );
        const onDisk = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-extract-'));
        await buildE1m1(new FsAssetStore(onDisk));
        /* the fixture's SVG is from before the writer stopped drawing a background rect, so the
         * map is held against a run on disk */
        for (const f of ['maps/freedoom1.e1m1.svg', 'manifest.json', 'assets-manifest.json']) {
            expect(text(f)).toBe(fs.readFileSync(path.join(onDisk, f), 'utf8'));
        }
        const built = LocalManifestSchema.parse(JSON.parse(text('manifest.json') ?? ''));
        const fixture = LocalManifestSchema.parse(
            JSON.parse(fs.readFileSync(path.join(FIXTURE, 'manifest.json'), 'utf8')),
        );
        expect(built.locations['freedoom1.e1m1']).toEqual(fixture.locations['freedoom1.e1m1']);
        /* not a budget: room for a loaded machine */
    }, 600_000);
});
