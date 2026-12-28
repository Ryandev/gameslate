import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BytesInputSet, loadQuickJs } from '@gameslate/sdk/host';
import { LocalManifestSchema } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { encodePng } from '@gameslate/sources';
import { extractToStore, openExtraction, type ExtractRequest } from '@gameslate/sdk/assets-core';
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

/* a campaign: "pics" and the atlas "atlas" name no place, each level "mN" names its own and links
 * the atlas "c" that "atlas" writes (the Doom plugin's shape, 0.10.16) */
function levelsGuest(levels: string[], listed = ['pics', 'atlas', ...levels]): string {
    return `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ${JSON.stringify(listed)}.map(id => ({
        id, label: id, ...(id.startsWith('m') ? { locations: [id] } : {}) })), notes: [] }),
    buildAsset: (gameId, id) => {
        const bin = bytes => __gsAssetsHost.emitBinary(new Uint8Array(bytes).buffer);
        if (id === 'pics') return JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }]);
        if (id === 'atlas') return JSON.stringify([{ kind: 'image', id: 'c', width: 1, height: 1, pixels: bin([1, 2, 3, 255]) }]);
        if (id === 'm9') throw new Error('malformed');
        return JSON.stringify([{ kind: 'mesh', id, data: bin(${GS3D_EMPTY}), atlas: 'c' }]);
    },
};`;
}

async function sessionOver(
    code: string,
    store: MemoryAssetStore,
    extra: Partial<ExtractRequest> = {},
) {
    const session = openExtraction({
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
    const ask = (...ids: string[]) => session.build(session.assets.filter(a => ids.includes(a.id)));
    return { session, ask };
}

describe('an extraction kept open for the parts that are asked for', () => {
    it('DEMO-51: a level asked for is built with what it waits for and nothing else; a level nobody asks for is never built', async () => {
        const store = new MemoryAssetStore();
        const { session, ask } = await sessionOver(levelsGuest(['m1', 'm2', 'm3']), store);
        ask('m2');
        /* m2, and the two parts listed before the atlas it waits for */
        expect(session.result).toMatchObject({ built: 3, failed: [] });
        expect(store.list('meshes')).toEqual(['m2.bin', 'm2.png']);
        expect(store.list('atlases')).toEqual(['c.png']);
        ask('m3');
        expect(session.result.built).toBe(4);
        expect(store.list('meshes')).toEqual(['m2.bin', 'm2.png', 'm3.bin', 'm3.png']);
        /* m1 was never asked for: no file of it, and no part of the run built it */
        expect(store.list('meshes').some(f => f.startsWith('m1'))).toBe(false);
        session.close();
    });

    it('DEMO-51: a part asked for again is not built again, and the files of each part land as it does', async () => {
        const store = new MemoryAssetStore();
        const told: string[][] = [];
        const { session, ask } = await sessionOver(levelsGuest(['m1', 'm2']), store, {
            onStored: files => told.push([...files]),
        });
        ask('m1');
        const after = told.length;
        ask('m1');
        ask('pics', 'atlas');
        expect(told).toHaveLength(after);
        expect(session.result.built).toBe(3);
        expect(told.at(-1)).toContain('assets-manifest.json');
        session.close();
    });

    it('DEMO-51: a part that waits for something no part writes fails with why, after the others were tried, and the next ask still builds', async () => {
        const store = new MemoryAssetStore();
        const { session, ask } = await sessionOver(
            levelsGuest(['m1', 'm2'], ['m1', 'pics', 'm2']),
            store,
        );
        ask('m1');
        expect(session.result.built).toBe(1);
        expect(session.result.failed).toEqual([
            {
                id: 'm1',
                error: 'm1: its atlas c was never written (no asset of this run wrote it)',
            },
        ]);
        ask('m2');
        expect(session.result.failed.map(f => f.id)).toEqual(['m1', 'm2']);
        session.close();
    });

    it('DEMO-53: the count is of what was asked for and what it waited on, not of the list', async () => {
        const seen: Array<[number, number]> = [];
        const { session, ask } = await sessionOver(
            levelsGuest(['m1', 'm2', 'm3']),
            new MemoryAssetStore(),
            { onProgress: (d, t) => seen.push([d, t]) },
        );
        ask('m2');
        expect(seen).toEqual([
            [0, 1],
            [1, 1],
            [2, 2],
            [3, 3],
        ]);
        ask('m3');
        expect(seen.at(-1)).toEqual([4, 4]);
        session.close();
    });

    it('DEMO-55: a part that throws fails alone; the other places are built when asked', async () => {
        const store = new MemoryAssetStore();
        const { session, ask } = await sessionOver(levelsGuest(['m9', 'm1']), store);
        ask('m9');
        expect(session.result.failed).toEqual([
            { id: 'm9', error: expect.stringContaining('malformed') },
        ]);
        ask('m1');
        expect(session.result.failed).toHaveLength(1);
        expect(store.list('meshes')).toEqual(['m1.bin', 'm1.png']);
        session.close();
    });
});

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

    it('DEMO-07: a list that finds nothing creates no folders on the store', async () => {
        const store = new MemoryAssetStore();
        const made: string[] = [];
        const makeFolders = store.makeFolders.bind(store);
        store.makeFolders = dirs => {
            made.push(...dirs);
            makeFolders(dirs);
        };
        await run(GUEST.replace("['a', 'bad']", '[]'), store);
        expect(made).toEqual([]);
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

/* `yarn ui:demo` fetches Freedoom and sets this, so the check can't skip where a pin is made
 * (DEMO-57, #288): a missing file or plugin build then fails the first test below. */
const REQUIRED = process.env.GAMESLATE_REQUIRE_FREEDOOM1 === '1';
/* set by the same tool when the plugin tried is an unreleased build (REMOTE-35) */
const UNRELEASED = process.env.GAMESLATE_EXTRACTOR_VERSION;

describe.runIf(REQUIRED)('the real Doom extractor check is required', () => {
    it('DEMO-57: with the check required, Freedoom 1 and the built plugin are there, not skipped', () => {
        expect(WAD, 'GAMESLATE_FREEDOOM1_WAD is not set').toBeTruthy();
        expect(fs.existsSync(WAD ?? ''), `${WAD} is not there`).toBe(true);
        expect(fs.existsSync(PLUGIN), 'dist/plugins/idtech1 is not built: run yarn build').toBe(
            true,
        );
    });
});

const SKIP_REAL = !REQUIRED && (!WAD || !fs.existsSync(PLUGIN));

describe.skipIf(SKIP_REAL)('the real Doom extractor in memory', () => {
    it("DEMO-07: Freedoom 1 through the plugin built by `yarn build` gives in memory the files it gives on disk for its first map, and the committed fixture's route graph and place", async () => {
        expect(stalePluginBuild(ROOT, 'idtech1', UNRELEASED)).toBeNull();
        const code = fs.readFileSync(PLUGIN, 'utf8');
        const wad = fs.readFileSync(WAD ?? '');
        /* only E1M1, the map the fixture holds: a whole run took 160 s alone and 500 s loaded */
        const buildE1m1 = async (store: MemoryAssetStore | FsAssetStore) => {
            const session = openExtraction({
                quickJs: await loadQuickJs(),
                pluginId: 'idtech1',
                code,
                gameId: 'doom',
                inputs: new BytesInputSet([{ name: 'freedoom1.wad', bytes: wad }]),
                pick: 'files',
                store,
                encoders: { png: encodePng, webp: null },
            });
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

    it('DEMO-51: Freedoom 1 asked for one level builds its part and the three it waits on (the pictures, the bestiary, the atlas) and no other level, with the same files that level has in a whole run', async () => {
        expect(stalePluginBuild(ROOT, 'idtech1', UNRELEASED)).toBeNull();
        const code = fs.readFileSync(PLUGIN, 'utf8');
        const wad = fs.readFileSync(WAD ?? '');
        const open = async (store: MemoryAssetStore) =>
            openExtraction({
                quickJs: await loadQuickJs(),
                pluginId: 'idtech1',
                code,
                gameId: 'doom',
                inputs: new BytesInputSet([{ name: 'freedoom1.wad', bytes: wad }]),
                pick: 'files',
                store,
                encoders: { png: encodePng, webp: null },
            });
        const asked = new MemoryAssetStore();
        const session = await open(asked);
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
        const all = await open(whole);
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
