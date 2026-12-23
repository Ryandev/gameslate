import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BytesInputSet, loadQuickJs } from '@gameslate/sdk/host';
import { LocalManifestSchema } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { encodePng } from '@gameslate/sources';
import { extractToStore, type ExtractRequest } from '@gameslate/sdk/assets-core';
import { stalePluginBuild } from './built-plugin.js';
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
            encoders: { png: encodePng, webp: null },
        });
        expect(result.notes).toEqual(['first byte 7 of in.bin']);
        expect(result.built).toBe(1);
        expect(result.failed).toEqual([{ id: 'bad', error: expect.stringContaining('malformed') }]);
        expect(store.list('navs')).toEqual(['a.json']);
    });
});

const ADD_WASM = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100,
    100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
]);
const GS3D_EMPTY = '[71, 83, 51, 68, 1, ...new Array(27).fill(0)]';

/* a map ("m1") that links the atlas "c", which another asset ("atlas") builds */
function atlasGuest(order: string[]): string {
    return `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ${JSON.stringify(order)}.map(id => ({ id, label: id })), notes: [] }),
    buildAsset: (gameId, id) => {
        const bin = bytes => __gsAssetsHost.emitBinary(new Uint8Array(bytes).buffer);
        if (id === 'm1') return JSON.stringify([{ kind: 'mesh', id: 'm1', data: bin(${GS3D_EMPTY}), atlas: 'c' }]);
        if (id === 'broken') throw new Error('malformed');
        return JSON.stringify([{ kind: 'image', id: 'c', width: 1, height: 1, pixels: bin([1, 2, 3, 255]) }]);
    },
};`;
}

async function run(code: string, store: MemoryAssetStore, extra: Partial<ExtractRequest> = {}) {
    return extractToStore({
        quickJs: await loadQuickJs(),
        pluginId: 'p',
        code,
        gameId: 'g',
        inputs: new BytesInputSet([{ name: 'in.bin', bytes: new Uint8Array([7]) }]),
        pick: 'files',
        store,
        encoders: { png: encodePng, webp: null },
        ...extra,
    });
}

describe("an extraction with no disk: what the daemon's job does too", () => {
    it.each([
        ['the map listed first', ['m1', 'atlas']],
        ['the atlas listed first', ['atlas', 'm1']],
    ])('DEMO-07: %s, the map waits for the atlas and both are written', async (_n, order) => {
        const store = new MemoryAssetStore();
        const result = await run(atlasGuest(order), store);
        expect(result.failed).toEqual([]);
        expect(result.built).toBe(2);
        expect(store.list('atlases')).toEqual(['c.png']);
        expect(store.list('meshes')).toEqual(['m1.bin', 'm1.png']);
    });

    it('DEMO-36: the run says how many of its assets are through as it goes, failed ones included, once the list is known and after each', async () => {
        const seen: Array<[number, number]> = [];
        const code = GUEST.replace("['a', 'bad']", "['a', 'bad', 'c']");
        await run(code, new MemoryAssetStore(), { onProgress: (d, t) => seen.push([d, t]) });
        expect(seen).toEqual([
            [0, 3],
            [1, 3],
            [2, 3],
            [3, 3],
        ]);
    });

    it("MAP-51, MAP-52, DEMO-36: the part of the player's place is built first, and each part's files are told as it lands, the place's index with them", async () => {
        const place = (
            id: string,
        ) => `{ kind: 'location', id: '${id}', location: { name: '${id}', map: { viewBox: [1, 1], layers: [{
            id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/${id}.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })) }] } } }`;
        const code = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ['m1', 'm2'].map(id => ({ id, label: id, locations: [id] })), notes: [] }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        id === 'm1' ? ${place('m1')} : ${place('m2')},
    ]),
};`;
        const store = new MemoryAssetStore();
        const told: Array<{ files: string[]; listed: string[] }> = [];
        const result = await run(code, store, {
            firstLocation: 'm2',
            onStored: files =>
                told.push({
                    files: [...files],
                    listed: Object.keys(
                        LocalManifestSchema.parse(JSON.parse(store.readText('manifest.json') ?? ''))
                            .locations,
                    ),
                }),
        });
        expect(result.failed).toEqual([]);
        expect(told).toEqual([
            {
                files: ['assets-manifest.json', 'manifest.json', 'maps/m2.svg'],
                listed: ['m2'],
            },
            {
                files: ['assets-manifest.json', 'manifest.json', 'maps/m1.svg'],
                listed: ['m1', 'm2'],
            },
        ]);
    });

    it('DEMO-07: a map whose atlas is never built fails with why, as the job says it', async () => {
        const result = await run(atlasGuest(['m1']), new MemoryAssetStore());
        expect(result.built).toBe(0);
        expect(result.failed).toEqual([
            {
                id: 'm1',
                error: 'm1: its atlas c was never written (no asset of this run wrote it)',
            },
        ]);
        const broken = await run(atlasGuest(['m1', 'broken']), new MemoryAssetStore());
        expect(broken.failed.map(f => f.error)).toEqual([
            expect.stringContaining('malformed'),
            'm1: its atlas c was never written (assets that failed this run: broken)',
        ]);
    });

    it('DEMO-07: an asset that breaks a sandbox limit fails alone; the ones after it are built', async () => {
        const code = GUEST.replace("['a', 'bad']", "['a', 'deep', 'c']").replace(
            "if (id === 'bad') throw new Error('malformed');",
            "if (id === 'deep') { const down = n => down(n + 1) + 1; down(0); }",
        );
        const store = new MemoryAssetStore();
        const result = await run(code, store);
        expect(result.failed.map(f => f.id)).toEqual(['deep']);
        expect(result.built).toBe(2);
        expect(store.list('navs')).toEqual(['a.json', 'c.json']);
    });

    it("DEMO-07: the plugin's WebAssembly is given to the asset code", async () => {
        const code = GUEST.replace(
            "notes: ['first byte ' + first",
            "notes: ['sum ' + __gsWasm.call('add.wasm', 'add', first, 1)",
        );
        const result = await run(code, new MemoryAssetStore(), {
            wasm: [{ file: 'add.wasm', bytes: ADD_WASM }],
        });
        expect(result.notes[0]).toMatch(/^sum 8/);
    });

    it('DEMO-07: a list that finds nothing writes nothing and leaves an earlier run alone', async () => {
        const store = new MemoryAssetStore();
        await run(GUEST, store);
        const before = store.list('navs');
        expect(before).toEqual(['a.json']);
        const files = [...store.entries()].map(([name, bytes]) => [name, bytes.length]);
        const empty = GUEST.replace("['a', 'bad']", '[]');
        const result = await run(empty, store);
        expect(result).toMatchObject({ built: 0, failed: [] });
        expect([...store.entries()].map(([name, bytes]) => [name, bytes.length])).toEqual(files);
    });

    it('DEMO-07: the inputs are closed when the sandbox cannot be opened', async () => {
        let closed = 0;
        const inputs = new BytesInputSet([{ name: 'in.bin', bytes: new Uint8Array([7]) }]);
        const close = inputs.close.bind(inputs);
        inputs.close = () => {
            closed += 1;
            close();
        };
        await expect(
            run('throw new Error("does not load")', new MemoryAssetStore(), { inputs }),
        ).rejects.toThrow();
        expect(closed).toBe(1);
    });
});

describe.skipIf(!WAD || !fs.existsSync(PLUGIN))('the real Doom extractor in memory', () => {
    it("DEMO-07: Freedoom 1 through the plugin built by `yarn build` gives in memory the files it gives on disk, and the committed fixture's route graph and place", async () => {
        expect(stalePluginBuild(ROOT, 'idtech1')).toBeNull();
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
            encoders: { png: encodePng, webp: null },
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
            encoders: { png: encodePng, webp: null },
        });
        for (const f of ['maps/freedoom1.e1m1.svg', 'manifest.json', 'assets-manifest.json']) {
            expect(text(f)).toBe(fs.readFileSync(path.join(onDisk, f), 'utf8'));
        }
        const built = LocalManifestSchema.parse(JSON.parse(text('manifest.json') ?? ''));
        const fixture = LocalManifestSchema.parse(
            JSON.parse(fs.readFileSync(path.join(FIXTURE, 'manifest.json'), 'utf8')),
        );
        expect(built.locations['freedoom1.e1m1']).toEqual(fixture.locations['freedoom1.e1m1']);
        /* not a budget: the builder takes about 160 s alone, and took 500 s on a loaded laptop */
    }, 1_200_000);
});
