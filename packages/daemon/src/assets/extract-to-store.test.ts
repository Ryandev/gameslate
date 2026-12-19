import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadQuickJs, BytesInputSet } from '@gameslate/sdk/host';
import { LocalManifestSchema } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { extractToStore } from './extract-to-store.js';
import { FsAssetStore, MemoryAssetStore } from './store.js';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FIXTURE = path.join(ROOT, 'tools/fixtures/doom-freedoom');
const PLUGIN = path.join(ROOT, 'dist/plugins/idtech1/assets.js');
/* Freedoom 0.13.0's freedoom1.wad (BSD): never committed; fetched and checked by sha256 in the
 * plugin's repo (scripts/fetch-freedoom.mjs). */
const WAD = process.env.GAMESLATE_FREEDOOM1_WAD;

/* builds a route graph per asset; asset "bad" throws; reads the first byte of its input */
const GUEST = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: (gameId, inputs) => {
        const files = JSON.parse(inputs);
        const first = new Uint8Array(__gsAssetsHost.inputRead(files[0].handle, 0, 1))[0];
        return JSON.stringify({
            assets: ['a', 'bad'].map(id => ({ id, label: id })),
            notes: ['first byte ' + first + ' of ' + files[0].name],
        });
    },
    buildAsset: (gameId, id) => {
        if (id === 'bad') throw new Error('malformed');
        return JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }]);
    },
};`;

describe('an extraction with no disk', () => {
    it('DEMO-07: asset code reads inputs held as bytes and its outputs land in a memory store; a failed asset is said and the others stand', async () => {
        const store = new MemoryAssetStore();
        const result = extractToStore({
            quickJs: await loadQuickJs(),
            pluginId: 'p',
            code: GUEST,
            gameId: 'g',
            inputs: new BytesInputSet([{ name: 'in.bin', bytes: new Uint8Array([7, 8, 9]) }]),
            pick: 'files',
            store,
        });
        expect(result.notes).toEqual(['first byte 7 of in.bin']);
        expect(result.built).toBe(1);
        expect(result.failed).toEqual([{ id: 'bad', error: expect.stringContaining('malformed') }]);
        expect(store.list('navs')).toEqual(['a.json']);
    });
});

describe.skipIf(!WAD || !fs.existsSync(PLUGIN))('the real Doom extractor in memory', () => {
    it("DEMO-07: Freedoom 1 through the plugin built by `yarn build` gives in memory the files it gives on disk, and the committed fixture's route graph and place", async () => {
        const store = new MemoryAssetStore();
        const result = extractToStore({
            quickJs: await loadQuickJs(),
            pluginId: 'idtech1',
            code: fs.readFileSync(PLUGIN, 'utf8'),
            gameId: 'doom',
            inputs: new BytesInputSet([
                { name: 'freedoom1.wad', bytes: fs.readFileSync(WAD ?? '') },
            ]),
            pick: 'files',
            store,
        });
        expect(result.failed).toEqual([]);
        /* the fixture holds the first map only; the run builds them all. Its SVG is from before the
         * writer stopped drawing a background rect, so the map is held against a run on disk
         * instead, below. */
        const text = (f: string) => store.readText(f);
        expect(text('navs/freedoom1.e1m1.json')).toBe(
            fs.readFileSync(path.join(FIXTURE, 'navs/freedoom1.e1m1.json'), 'utf8'),
        );
        const onDisk = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-extract-'));
        extractToStore({
            quickJs: await loadQuickJs(),
            pluginId: 'idtech1',
            code: fs.readFileSync(PLUGIN, 'utf8'),
            gameId: 'doom',
            inputs: new BytesInputSet([
                { name: 'freedoom1.wad', bytes: fs.readFileSync(WAD ?? '') },
            ]),
            pick: 'files',
            store: new FsAssetStore(onDisk),
        });
        for (const f of ['maps/freedoom1.e1m1.svg', 'manifest.json', 'assets-manifest.json']) {
            expect(text(f)).toBe(fs.readFileSync(path.join(onDisk, f), 'utf8'));
        }
        const built = LocalManifestSchema.parse(JSON.parse(text('manifest.json') ?? ''));
        const fixture = LocalManifestSchema.parse(
            JSON.parse(fs.readFileSync(path.join(FIXTURE, 'manifest.json'), 'utf8')),
        );
        expect(built.locations['freedoom1.e1m1']).toEqual(fixture.locations['freedoom1.e1m1']);
    }, 300_000);
});
