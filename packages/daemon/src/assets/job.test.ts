import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import createDebug from 'debug';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadQuickJs, type WasmFile } from '@mabelguide/sdk/host';
import {
    LocalManifestSchema,
    type AssetOutputWire,
    type DeclaredPinCategories,
} from '@mabelguide/sdk';
import { readMapsBuilt, type AssetCode } from './build-record.js';
import { runAssetJob, type JobEvent } from './job.js';
import { announcesAssets } from './job-format.js';
import { AssetsAnnouncer } from '../plugins/assets-announcer.js';
import { isListingFailed, LISTING_FAILED } from './job-listing.js';
import { loadWebpEncoder, type WebpEncoder } from './webp.js';

/* The job against a hand-written asset guest; tests/sandbox-plugins.test.ts runs the real one. */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

/* what a build records it was built with (SETTINGS-46) */
const ASSET_CODE = { pluginId: 'p', name: 'P', version: '1.0.0', sha256: 'c'.repeat(64) };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-job-'));

/* builds a route graph per asset; asset "bad" throws; reports the first byte of each input */
const GUEST = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: (gameId, inputs, pick) => {
        const files = JSON.parse(inputs);
        const first = new Uint8Array(__gsAssetsHost.inputRead(files[0].handle, 0, 1))[0];
        return JSON.stringify({
            assets: ['a', 'bad', 'c'].map(id => ({ id, label: id.toUpperCase() })),
            notes: ['first byte ' + first + ', picked ' + pick],
        });
    },
    buildAsset: (gameId, id) => {
        if (id === 'bad') throw new Error('malformed');
        return JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }]);
    },
};`;

async function run(
    opts: {
        code?: string;
        cancelAfter?: number;
        dir?: string;
        input?: number[];
        /* the input's size, its bytes past `input` zero */
        inputBytes?: number;
        coreVersion?: string;
        wasm?: WasmFile[];
        pinCategories?: DeclaredPinCategories;
        partial?: boolean;
        onlyParts?: string[];
        assetCode?: AssetCode;
        firstLocation?: string | null;
        /* the lists' clock (ASSETS-71) */
        now?: () => number;
        /* the trailing write's timer (ASSETS-73) */
        later?: (fn: () => void, ms: number) => () => void;
        /* told each event as it happens, with the folder the run writes to */
        onEvent?: (e: JobEvent, out: string) => void;
    } = {},
) {
    const dir = opts.dir ?? tmp();
    const input = path.join(dir, 'input.bin');
    fs.writeFileSync(input, Uint8Array.from(opts.input ?? [42, 1, 2]));
    if (opts.inputBytes !== undefined) fs.truncateSync(input, opts.inputBytes);
    const out = path.join(dir, 'out');
    const events: JobEvent[] = [];
    const result = await runAssetJob(
        quickJs,
        {
            coreVersion: opts.coreVersion ?? 'test',
            pluginId: 'p',
            assetCode: opts.assetCode ?? ASSET_CODE,
            gameId: 'g',
            code: opts.code ?? GUEST,
            pinCategories: opts.pinCategories ?? [],
            wasm: opts.wasm,
            inputs: [input],
            pick: 'files',
            partial: opts.partial,
            ...(opts.onlyParts ? { onlyParts: opts.onlyParts } : {}),
            outDir: out,
            firstLocation: opts.firstLocation,
            now: opts.now,
            later: opts.later,
        },
        {
            onEvent: e => {
                events.push(e);
                opts.onEvent?.(e, out);
            },
            isCancelled: () => events.length > (opts.cancelAfter ?? Infinity),
            log: () => {},
        },
    );
    return { result, events, out, dir };
}

/* (module (func (export "add") (param i32 i32) (result i32) (i32.add (local.get 0) (local.get 1))))
 * The sdk's tests assemble their modules (src/host/testing/wasm-modules.ts); that helper isn't
 * published, so the daemon keeps its one module's bytes here. */
/* every asset builds: a run with it fails nothing */
const WHOLE_GUEST = GUEST.replace("if (id === 'bad') throw new Error('malformed');", '');

const ADD_WASM = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100,
    100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
]);

describe('runAssetJob', () => {
    it("gives the asset code the plugin's WebAssembly", async () => {
        const code = GUEST.replace(
            "notes: ['first byte ' + first",
            "notes: ['sum ' + __gsWasm.call('add.wasm', 'add', first, 1)",
        );
        const { events } = await run({ code, wasm: [{ file: 'add.wasm', bytes: ADD_WASM }] });
        expect(events[0]).toMatchObject({ kind: 'listed', notes: ['sum 43, picked files'] });
    });

    it('lists, builds each asset, and carries on past one that fails', async () => {
        const { result, events, out } = await run();
        expect(result).toEqual({
            built: 2,
            upToDate: 0,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(events[0]).toEqual({
            kind: 'listed',
            total: 3,
            notes: ['first byte 42, picked files'],
        });
        expect(events.map(e => e.kind)).toEqual([
            'listed',
            'started',
            'built',
            'listsWritten',
            'started',
            'failed',
            'started',
            'built',
            'listsWritten',
        ]);
        expect(events[5]).toMatchObject({ id: 'bad', error: expect.stringMatching(/malformed/) });
        expect(
            JSON.parse(fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8')).navs,
        ).toEqual(['a', 'c']);
    });

    /* review of 6387e83 (2026-12-16): only callMs bounded how often a plugin swept a file */
    it('SETTINGS-64: fails an asset that reads a file past its budget, though it caught the refusal', async () => {
        const code = GUEST.replace("'bad'", "'sweep'")
            .replace(
                "if (id === 'bad') throw new Error('malformed');",
                `if (id === 'sweep') {
                const f = JSON.parse(inputs)[0];
                try { for (;;) __gsAssetsHost.inputRead(f.handle, 0, f.size); } catch (e) {}
            }`,
            )
            .replace('buildAsset: (gameId, id) =>', 'buildAsset: (gameId, id, inputs) =>');
        const { result, events } = await run({ code, inputBytes: 8 * 1024 * 1024 });
        expect(events.find(e => e.kind === 'failed')).toMatchObject({
            id: 'sweep',
            error: expect.stringMatching(/input\.bin was read more than 3 times over/),
        });
        /* the next asset gets a fresh sandbox, and builds */
        expect(result).toMatchObject({ built: 2, failed: 1 });
    });

    it("hands the plugin the core's named inputs (the game's registry data) under their names", async () => {
        const dir = tmp();
        const input = path.join(dir, 'game.bin');
        const registry = path.join(dir, 'manifest.json');
        fs.writeFileSync(input, Uint8Array.of(1));
        fs.writeFileSync(registry, '{}');
        const NAMES = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: (gameId, inputs) => JSON.stringify({
        assets: [],
        notes: JSON.parse(inputs).map(f => f.name + ' ' + f.size),
    }),
    buildAsset: () => '[]',
};`;
        const events: JobEvent[] = [];
        await runAssetJob(
            quickJs,
            {
                coreVersion: 'test',
                pluginId: 'p',
                assetCode: ASSET_CODE,
                pinCategories: [],
                gameId: 'g',
                code: NAMES,
                inputs: [input],
                inputRoot: dir,
                namedInputs: [{ path: registry, name: 'registry/manifest.json' }],
                pick: 'folder',
                outDir: path.join(dir, 'out'),
            },
            { onEvent: e => events.push(e), isCancelled: () => false, log: () => {} },
        );
        expect(events[0]).toMatchObject({ notes: ['game.bin 1', 'registry/manifest.json 2'] });
    });

    /* Regression: the Zelda job replaced a texture pack's HD icons with vanilla ones, since the
     * plugin never saw the port's mods/ folder (now checked end to end in the plugin's repo). */
    it('names inputs in subfolders of the picked folder by their path under it', async () => {
        const dir = tmp();
        fs.mkdirSync(path.join(dir, 'mods'));
        const base = path.join(dir, 'game.o2r');
        const pack = path.join(dir, 'mods', 'hd.o2r');
        fs.writeFileSync(base, Uint8Array.of(1));
        fs.writeFileSync(pack, Uint8Array.of(1, 2));
        const NAMES = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: (gameId, inputs) => JSON.stringify({
        assets: [],
        notes: JSON.parse(inputs).map(f => f.name + ' ' + f.size),
    }),
    buildAsset: () => '[]',
};`;
        const events: JobEvent[] = [];
        await runAssetJob(
            quickJs,
            {
                coreVersion: 'test',
                pluginId: 'p',
                assetCode: ASSET_CODE,
                pinCategories: [],
                gameId: 'g',
                code: NAMES,
                inputs: [base, pack],
                inputRoot: dir,
                pick: 'folder',
                outDir: path.join(dir, 'out'),
            },
            { onEvent: e => events.push(e), isCancelled: () => false, log: () => {} },
        );
        expect(events[0]).toMatchObject({ notes: ['game.o2r 1', 'mods/hd.o2r 2'] });
    });

    it('builds across several builders, finishing in any order, and writes everything once', async () => {
        const dir = tmp();
        const input = path.join(dir, 'input.bin');
        fs.writeFileSync(input, Uint8Array.of(42));
        const built: string[] = [];
        const nav = (id: string): AssetOutputWire => ({
            kind: 'nav',
            id,
            graph: { schemaVersion: 1, areas: [], links: [] },
        });
        /* each builder answers after a delay that reverses the queue order */
        const spawn = () => ({
            build: (id: string) =>
                new Promise<{ outputs: AssetOutputWire[]; binaries: Uint8Array[] }>(
                    (resolve, reject) =>
                        setTimeout(
                            () => {
                                built.push(id);
                                if (id === 'bad') reject(new Error('malformed'));
                                else resolve({ outputs: [nav(id)], binaries: [] });
                            },
                            id === 'a' ? 30 : 5,
                        ),
                ),
            isAlive: () => true,
            close: () => undefined,
        });
        const events: JobEvent[] = [];
        const result = await runAssetJob(
            quickJs,
            {
                coreVersion: 'test',
                pluginId: 'p',
                assetCode: ASSET_CODE,
                pinCategories: [],
                gameId: 'g',
                code: GUEST,
                inputs: [input],
                pick: 'files',
                outDir: path.join(dir, 'out'),
            },
            { onEvent: e => events.push(e), isCancelled: () => false, log: () => {} },
            { parallel: { count: 3, spawn } },
        );
        expect(result).toEqual({
            built: 2,
            upToDate: 0,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(built.sort()).toEqual(['a', 'bad', 'c']);
        expect(events.filter(e => 'done' in e).map(e => ('done' in e ? e.done : 0))).toEqual([
            1, 2, 3,
        ]);
        const index = JSON.parse(
            fs.readFileSync(path.join(dir, 'out', 'assets-manifest.json'), 'utf8'),
        );
        expect(index.navs).toEqual(['a', 'c']);
    });

    /* Review fix: a dead thread never answered, so the job waited forever. */
    it('carries on without a builder whose thread died, and fails what nobody is left to build', async () => {
        const nav = (id: string): AssetOutputWire => ({
            kind: 'nav',
            id,
            graph: { schemaVersion: 1, areas: [], links: [] },
        });
        /* builder 0 dies on its first asset; builder 1 (when there is one) builds normally */
        const pool = (survivors: number) => {
            let spawned = 0;
            return () => {
                const n = spawned++;
                let alive = true;
                return {
                    build: (id: string) =>
                        new Promise<{ outputs: AssetOutputWire[]; binaries: Uint8Array[] }>(
                            (resolve, reject) =>
                                setTimeout(() => {
                                    if (n >= survivors) {
                                        alive = false;
                                        reject(new Error('a builder thread stopped (exit 1)'));
                                    } else resolve({ outputs: [nav(id)], binaries: [] });
                                }, 5),
                        ),
                    isAlive: () => alive,
                    close: () => undefined,
                };
            };
        };
        const runWith = async (survivors: number) => {
            const dir = tmp();
            const input = path.join(dir, 'input.bin');
            fs.writeFileSync(input, Uint8Array.of(42));
            const events: JobEvent[] = [];
            const result = await runAssetJob(
                quickJs,
                {
                    coreVersion: 'test',
                    pluginId: 'p',
                    assetCode: ASSET_CODE,
                    pinCategories: [],
                    gameId: 'g',
                    code: GUEST,
                    inputs: [input],
                    pick: 'files',
                    outDir: path.join(dir, 'out'),
                },
                { onEvent: e => events.push(e), isCancelled: () => false, log: () => {} },
                { parallel: { count: 2, spawn: pool(survivors) } },
            );
            return { result, events };
        };
        /* one of two survives: the dead one's asset fails, the survivor builds the other two */
        expect((await runWith(1)).result).toEqual({
            built: 2,
            upToDate: 0,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        /* none survive: two fail as they die, the third because nobody is left */
        const none = await runWith(0);
        expect(none.result).toEqual({
            built: 0,
            upToDate: 0,
            failed: 3,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(none.events.at(-1)).toMatchObject({
            error: 'no builder thread was left to build it',
        });
    });

    /* Regression (2026-12-06, Freedoom 2's first build): builder threads finished maps before the
     * atlas they link to, and the maps failed with "its atlas freedoom2 isn't built". */
    describe('a mesh whose atlas another asset builds', () => {
        type Built = { outputs: AssetOutputWire[]; binaries: Uint8Array[] };
        const GS3D_EMPTY = Uint8Array.from([71, 83, 51, 68, 1, ...new Array<number>(27).fill(0)]);
        const map = (id: string, atlas = 'c'): Built => ({
            outputs: [{ kind: 'mesh', id, data: 0, atlas }],
            binaries: [GS3D_EMPTY],
        });
        const atlas = (id = 'c', webpQuality?: number): Built => ({
            outputs: [
                {
                    kind: 'image',
                    id,
                    width: 1,
                    height: 1,
                    pixels: 0,
                    ...(webpQuality ? { encoding: { format: 'webp', quality: webpQuality } } : {}),
                },
            ],
            binaries: [Uint8Array.of(1, 2, 3, 255)],
        });
        const MAPS_AND_ATLAS = { 'c.map01': map('c.map01'), 'c.map02': map('c.map02') };

        /*
         * Lists the plan's ids in order, over `builders` threads. The `last` asset's build answers
         * only once every asset listed before it has been answered and taken by the job (a
         * macrotask later), so it finishes after them.
         */
        async function runOrdered(
            plan: Record<string, Built | 'fails'>,
            opts: {
                last?: string;
                builders?: number;
                dir?: string;
                coreVersion?: string;
                cancelAfterStarts?: number;
                webp?: WebpEncoder;
                onlyParts?: string[];
            } = {},
        ) {
            const ids = Object.keys(plan);
            const last = opts.last ?? 'atlas.c';
            const dir = opts.dir ?? tmp();
            const input = path.join(dir, 'input.bin');
            fs.writeFileSync(input, Uint8Array.of(42));
            let othersLeft = ids.indexOf(last);
            let release = () => {};
            const othersDone = new Promise<void>(resolve => {
                release = () => setTimeout(resolve, 0);
            });
            const spawn = () => ({
                build: async (id: string): Promise<Built> => {
                    if (id === last) await othersDone;
                    else if (ids.indexOf(id) < ids.indexOf(last) && --othersLeft === 0) release();
                    const built = plan[id];
                    if (built === undefined || built === 'fails') throw new Error('malformed');
                    return built;
                },
                isAlive: () => true,
                close: () => undefined,
            });
            const events: JobEvent[] = [];
            const started = () => events.filter(e => e.kind === 'started').length;
            const out = path.join(dir, 'out');
            const result = await runAssetJob(
                quickJs,
                {
                    coreVersion: opts.coreVersion ?? 'test',
                    pluginId: 'p',
                    assetCode: ASSET_CODE,
                    pinCategories: [],
                    gameId: 'g',
                    code: GUEST.replace("['a', 'bad', 'c']", JSON.stringify(ids)),
                    inputs: [input],
                    pick: 'files',
                    ...(opts.onlyParts ? { partial: true, onlyParts: opts.onlyParts } : {}),
                    outDir: out,
                },
                {
                    onEvent: e => events.push(e),
                    isCancelled: () => started() >= (opts.cancelAfterStarts ?? Infinity),
                    log: () => {},
                },
                { webp: opts.webp ?? null, parallel: { count: opts.builders ?? 2, spawn } },
            );
            const failure = (id: string) =>
                events.flatMap(e => (e.kind === 'failed' && e.id === id ? [e.error] : []))[0];
            return { result, events, out, dir, failure };
        }

        it("is written once the atlas is, and holding it doesn't hold up its builder", async () => {
            /* two builders, three assets: the atlas is only built if a held map frees its builder */
            /* a held map that kept its builder would leave the atlas unbuilt and the job waiting */
            const { result, events, out } = await Promise.race([
                runOrdered({ ...MAPS_AND_ATLAS, 'atlas.c': atlas() }),
                new Promise<never>((_, reject) =>
                    setTimeout(
                        () => reject(new Error('a held map held up its builder: no atlas built')),
                        2000,
                    ),
                ),
            ]);
            expect(result).toEqual({
                built: 3,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(events.slice(1).map(e => `${e.kind} ${'id' in e ? e.id : ''}`)).toEqual([
                'started c.map01',
                'started c.map02',
                'started atlas.c',
                'built atlas.c',
                'built c.map01',
                'built c.map02',
                'listsWritten ',
            ]);
            expect(fs.statSync(path.join(out, 'atlases', 'c.png')).nlink).toBe(3);
            const index = JSON.parse(
                fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8'),
            );
            expect(index.meshes).toEqual(['c.map01', 'c.map02']);
        });

        it('links a WebP atlas once it is written', async () => {
            const webp = await loadWebpEncoder();
            const { result, out } = await runOrdered(
                { ...MAPS_AND_ATLAS, 'atlas.c': atlas('c', 88) },
                { webp },
            );
            expect(result).toEqual({
                built: 3,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(fs.statSync(path.join(out, 'atlases', 'c.webp')).nlink).toBe(3);
            expect(fs.existsSync(path.join(out, 'meshes', 'c.map01.webp'))).toBe(true);
        });

        /* #461: a plugin that changed from PNG to WebP failed every picture of every player who
         * had built before ("a webp image, but this game's images are png"). */
        const icon = (id: string, webpQuality?: number): Built => ({
            outputs: [
                {
                    kind: 'image',
                    id,
                    width: 1,
                    height: 1,
                    pixels: 0,
                    purpose: 'icon',
                    ...(webpQuality ? { encoding: { format: 'webp', quality: webpQuality } } : {}),
                },
            ],
            binaries: [Uint8Array.of(1, 2, 3, 255)],
        });
        const indexOf = (out: string): unknown =>
            JSON.parse(fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8'));

        it('builds every part again in the new format when the plugin changed it (MAP-117)', async () => {
            const webp = await loadWebpEncoder();
            const dir = tmp();
            await runOrdered({ a: icon('a'), b: icon('b') }, { dir, last: 'b' });
            const { result, out, failure } = await runOrdered(
                { a: icon('a', 80), b: icon('b', 80) },
                { dir, last: 'b', webp, coreVersion: 'newer' },
            );
            expect(failure('a')).toBeUndefined();
            expect(result).toMatchObject({ built: 2, failed: 0 });
            expect(indexOf(out)).toMatchObject({ imageExt: 'webp', icons: ['a', 'b'] });
            expect(fs.existsSync(path.join(out, 'icons', 'a.webp'))).toBe(true);
        });

        it('builds again a part kept in the other format, instead of listing it as the new one (MAP-118)', async () => {
            const webp = await loadWebpEncoder();
            const dir = tmp();
            const first = await runOrdered({ a: icon('a'), b: icon('b') }, { dir, last: 'b' });
            /* b's file is gone, so b builds; a still stamps as up to date, in PNG */
            fs.rmSync(path.join(first.out, 'icons', 'b.png'));
            const { result, out, failure } = await runOrdered(
                { a: icon('a', 80), b: icon('b', 80) },
                { dir, last: 'none', webp },
            );
            expect(failure('a')).toBeUndefined();
            expect(failure('b')).toBeUndefined();
            expect(result).toMatchObject({ built: 2, upToDate: 0, failed: 0 });
            expect(indexOf(out)).toMatchObject({ imageExt: 'webp', icons: ['a', 'b'] });
            expect(fs.existsSync(path.join(out, 'icons', 'a.webp'))).toBe(true);
        });

        it('refuses a build of some parts in the other format, before anything is written, for it would drop the pictures of the rest (ASSETS-80)', async () => {
            const webp = await loadWebpEncoder();
            const dir = tmp();
            const first = await runOrdered({ a: icon('a'), b: icon('b') }, { dir, last: 'b' });
            const listsBefore = fs.readFileSync(
                path.join(first.out, 'assets-manifest.json'),
                'utf8',
            );
            await expect(
                runOrdered(
                    { a: icon('a', 80), b: icon('b', 80) },
                    { dir, last: 'b', webp, coreVersion: 'newer', onlyParts: ['a'] },
                ),
            ).rejects.toThrow(/whole game/);
            expect(fs.readFileSync(path.join(first.out, 'assets-manifest.json'), 'utf8')).toBe(
                listsBefore,
            );
            expect(fs.existsSync(path.join(first.out, 'icons', 'a.webp'))).toBe(false);
            expect(fs.existsSync(path.join(first.out, 'icons', 'a.png'))).toBe(true);
        });

        it('builds the parts asked for in the format the rest are in', async () => {
            const dir = tmp();
            await runOrdered({ a: icon('a'), b: icon('b') }, { dir, last: 'b' });
            const { result, out } = await runOrdered(
                { a: icon('a'), b: icon('b') },
                { dir, last: 'b', coreVersion: 'newer', onlyParts: ['a'] },
            );
            expect(result).toMatchObject({ built: 1, failed: 0 });
            expect(indexOf(out)).toMatchObject({ imageExt: 'png', icons: ['a', 'b'] });
        });

        it('says in the log why a build failed (MAP-119)', async () => {
            const lines: string[] = [];
            const was = createDebug.log;
            const enabled = createDebug.disable();
            createDebug.enable('mabel:assets');
            createDebug.log = (...args: unknown[]) => lines.push(args.join(' '));
            try {
                await runOrdered({ a: icon('a'), b: 'fails' }, { last: 'b' });
            } finally {
                createDebug.log = was;
                createDebug.disable();
                createDebug.enable(enabled);
            }
            /* a first build: there are no earlier maps to say are shown */
            expect(lines.join('\n')).toMatch(/build of g failed: B?b?.*malformed/);
            expect(lines.join('\n')).not.toContain('earlier ones');
        });

        it('writes a held asset whose write frees another held one', async () => {
            /* "second" needs y, which "first" builds; "first" needs x, which comes last */
            const first: Built = {
                outputs: [
                    ...map('m1', 'x').outputs,
                    { kind: 'image', id: 'y', width: 1, height: 1, pixels: 1 },
                ],
                binaries: [GS3D_EMPTY, Uint8Array.of(1, 2, 3, 255)],
            };
            const { result, events } = await runOrdered(
                { second: map('m2', 'y'), first, 'atlas.x': atlas('x') },
                { last: 'atlas.x' },
            );
            expect(result).toEqual({
                built: 3,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(events.filter(e => e.kind === 'built').map(e => e.id)).toEqual([
                'atlas.x',
                'first',
                'second',
            ]);
        });

        it("fails, naming the run's failed assets, when the atlas asset failed", async () => {
            const { result, failure } = await runOrdered({ ...MAPS_AND_ATLAS, 'atlas.c': 'fails' });
            expect(result).toEqual({
                built: 0,
                upToDate: 0,
                failed: 3,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(failure('c.map01')).toBe(
                'c.map01: its atlas c was never written (assets that failed this run: atlas.c)',
            );
        });

        it('fails when no asset of the run builds the atlas', async () => {
            const { result, failure } = await runOrdered({ 'c.map01': map('c.map01') });
            expect(result).toEqual({
                built: 0,
                upToDate: 0,
                failed: 1,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(failure('c.map01')).toBe(
                'c.map01: its atlas c was never written (no asset of this run wrote it)',
            );
        });

        /* review fix: a cancel left held assets with no outcome, so done fell short of started */
        it('ends every held asset when the run is cancelled', async () => {
            const { result, events, failure } = await runOrdered(
                { ...MAPS_AND_ATLAS, 'atlas.c': atlas() },
                { cancelAfterStarts: 2 },
            );
            expect(result).toEqual({
                built: 0,
                upToDate: 0,
                failed: 2,
                cancelled: true,
                undeclaredPinCategories: [],
            });
            expect(events.at(-1)).toMatchObject({ done: 2 });
            expect(failure('c.map02')).toBe(
                'c.map02: its atlas c was never written (the run was cancelled first)',
            );
        });

        /* review fix: on a rerun a map linked the last run's atlas, still on disk, and counted as
         * built even when the atlas's own rebuild then failed */
        it('never links an atlas left on disk by a run whose asset is being rebuilt', async () => {
            const plan = { ...MAPS_AND_ATLAS, 'atlas.c': atlas() };
            const { dir, out } = await runOrdered(plan, { coreVersion: 'v1' });
            const rerun = await runOrdered(
                { ...plan, 'atlas.c': 'fails' },
                { dir, coreVersion: 'v2' },
            );
            expect(rerun.result).toEqual({
                built: 0,
                upToDate: 0,
                failed: 3,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(rerun.failure('c.map01')).toMatch(/was never written/);
            /* the last good build stays listed, and the next run rebuilds it */
            const index = JSON.parse(
                fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8'),
            );
            expect(index.meshes).toEqual(['c.map01', 'c.map02']);
            /* the held maps weren't stamped built: the same key with a working atlas rebuilds them */
            const third = await runOrdered(plan, { dir, coreVersion: 'v2' });
            expect(third.result).toEqual({
                built: 3,
                upToDate: 0,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            });
        });

        it('keeps the earlier index when a rerun is cancelled with maps held', async () => {
            const plan = { ...MAPS_AND_ATLAS, 'atlas.c': atlas() };
            const { dir, out } = await runOrdered(plan, { coreVersion: 'v1' });
            const rerun = await runOrdered(plan, { dir, coreVersion: 'v2', cancelAfterStarts: 2 });
            expect(rerun.result).toEqual({
                built: 0,
                upToDate: 0,
                failed: 2,
                cancelled: true,
                undeclaredPinCategories: [],
            });
            const index = JSON.parse(
                fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8'),
            );
            expect(index.meshes).toEqual(['c.map01', 'c.map02']);
        });

        it('names the failed assets too when a cancel ends a held asset', async () => {
            const { result, failure } = await runOrdered(
                { ...MAPS_AND_ATLAS, 'atlas.c': 'fails', 'atlas.z': atlas('z') },
                { builders: 1, cancelAfterStarts: 3 },
            );
            expect(result).toEqual({
                built: 0,
                upToDate: 0,
                failed: 3,
                cancelled: true,
                undeclaredPinCategories: [],
            });
            expect(failure('c.map01')).toBe(
                'c.map01: its atlas c was never written (the run was cancelled first; assets that failed this run: atlas.c)',
            );
        });

        /* MAP-21: Symphony of the Night rebuilt one whole-castle drawing in each of 30 zone
         * assets, because a layer had to draw a floorplan its own asset built */
        describe('a layer drawing a floorplan another asset builds', () => {
            const drawingOf = (id: string): AssetOutputWire => ({
                kind: 'floorplan',
                id,
                drawing: {
                    width: 10,
                    height: 10,
                    background: '#000000',
                    layers: [{ fill: '#112233', fillRule: 'evenodd', paths: ['M0 0L1 1Z'] }],
                },
            });
            const placeOn = (id: string, svg: string): AssetOutputWire => ({
                kind: 'location',
                id,
                location: {
                    name: id,
                    map: {
                        viewBox: [10, 10],
                        hysteresisMs: 500,
                        layers: [
                            {
                                id,
                                name: id,
                                priority: 1,
                                rooms: [],
                                svg,
                                affine: [1, 0, 0, 0, 1, 0],
                                headingOffsetDeg: 0,
                                headingSign: 1,
                                landmarks: ['x', 'y', 'z'].map(l => ({
                                    id: l,
                                    label: l,
                                    world: [0, 0, 0] as [number, number, number],
                                })),
                            },
                        ],
                    },
                },
            });
            /* a zone: its place on the castle's drawing, and a file of its own (its walk data) */
            const zone = (id: string, svg = 'maps/castle.svg'): Built => ({
                outputs: [
                    placeOn(id, svg),
                    { kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } },
                ],
                binaries: [],
            });
            const overview: Built = { outputs: [drawingOf('castle')], binaries: [] };
            const ZONES = { 'zone.a': zone('a'), 'zone.b': zone('b') };
            const manifestOf = (out: string) =>
                LocalManifestSchema.parse(
                    JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')),
                );

            it('MAP-21: writes each zone once the drawing is, whichever thread finishes first', async () => {
                const { result, events, out } = await runOrdered(
                    { ...ZONES, overview },
                    { last: 'overview' },
                );
                expect(result).toEqual({
                    built: 3,
                    upToDate: 0,
                    failed: 0,
                    cancelled: false,
                    undeclaredPinCategories: [],
                });
                expect(events.filter(e => e.kind === 'built').map(e => e.id)).toEqual([
                    'overview',
                    'zone.a',
                    'zone.b',
                ]);
                const layers = Object.values(manifestOf(out).locations).flatMap(
                    l => l.map?.layers.map(x => x.svg) ?? [],
                );
                expect(layers).toEqual(['maps/castle.svg', 'maps/castle.svg']);
                expect(fs.existsSync(path.join(out, 'maps', 'castle.svg'))).toBe(true);
            });

            it("MAP-21: fails a zone, naming the run's failed assets, when the drawing's asset failed", async () => {
                const { result, failure } = await runOrdered(
                    { ...ZONES, overview: 'fails' },
                    { last: 'overview' },
                );
                expect(result.failed).toBe(3);
                expect(failure('zone.a')).toBe(
                    'zone.a: its floorplan maps/castle.svg was never written (assets that failed this run: overview)',
                );
            });

            it('MAP-21: fails a zone whose drawing no asset of the run builds', async () => {
                const { result, failure } = await runOrdered({ 'zone.a': zone('a') });
                expect(result.failed).toBe(1);
                expect(failure('zone.a')).toBe(
                    'zone.a: its floorplan maps/castle.svg was never written (no asset of this run wrote it)',
                );
            });

            it('MAP-21: names every part a held asset waited for', async () => {
                const both: Built = {
                    outputs: [...zone('a').outputs, ...map('m').outputs],
                    binaries: map('m').binaries,
                };
                const { failure } = await runOrdered({ both });
                expect(failure('both')).toBe(
                    'both: its atlas c and its floorplan maps/castle.svg were never written (no asset of this run wrote it)',
                );
            });

            it("MAP-21: fails two assets that each draw the other's floorplan, saying so", async () => {
                const a: Built = {
                    outputs: [drawingOf('fa'), placeOn('a', 'maps/fb.svg')],
                    binaries: [],
                };
                const b: Built = {
                    outputs: [drawingOf('fb'), placeOn('b', 'maps/fa.svg')],
                    binaries: [],
                };
                const { result, failure } = await runOrdered({ a, b });
                expect(result.failed).toBe(2);
                expect(failure('a')).toBe(
                    'a: its floorplan maps/fb.svg was never written (built by b, which waits too)',
                );
            });

            it('MAP-21: a partial rebuild draws on the drawing an up-to-date asset keeps', async () => {
                const plan = { ...ZONES, overview };
                const { dir, out } = await runOrdered(plan, { last: 'overview' });
                fs.rmSync(path.join(out, 'navs', 'a.json'));
                const rerun = await runOrdered(plan, { dir, last: 'overview' });
                expect(rerun.result).toEqual({
                    built: 1,
                    upToDate: 2,
                    failed: 0,
                    cancelled: false,
                    undeclaredPinCategories: [],
                });
                expect(Object.keys(manifestOf(out).locations)).toEqual(['a', 'b']);
            });

            it('MAP-21: never draws on a drawing left on disk by a run whose asset now fails', async () => {
                const { dir, out } = await runOrdered(
                    { ...ZONES, overview },
                    { last: 'overview', coreVersion: 'v1' },
                );
                const rerun = await runOrdered(
                    { ...ZONES, overview: 'fails' },
                    { dir, last: 'overview', coreVersion: 'v2' },
                );
                expect(rerun.result.failed).toBe(3);
                expect(rerun.failure('zone.b')).toMatch(
                    /its floorplan maps\/castle.svg was never written/,
                );
                /* the last good build stays listed */
                expect(Object.keys(manifestOf(out).locations)).toEqual(['a', 'b']);
            });
        });

        it('links an atlas an up-to-date asset keeps', async () => {
            const plan = { ...MAPS_AND_ATLAS, 'atlas.c': atlas() };
            const { dir, out } = await runOrdered(plan);
            fs.rmSync(path.join(out, 'meshes', 'c.map01.bin'));
            const rerun = await runOrdered(plan, { dir });
            expect(rerun.result).toEqual({
                built: 1,
                upToDate: 2,
                failed: 0,
                cancelled: false,
                undeclaredPinCategories: [],
            });
            expect(fs.statSync(path.join(out, 'atlases', 'c.png')).nlink).toBe(3);
        });
    });

    it('starts no builder thread when everything is up to date', async () => {
        const first = await run({ code: GUEST.replace("'bad', ", '') });
        let spawned = 0;
        const spawn = () => {
            spawned++;
            throw new Error('nothing needed building');
        };
        const result = await runAssetJob(
            quickJs,
            {
                coreVersion: 'test',
                pluginId: 'p',
                assetCode: ASSET_CODE,
                pinCategories: [],
                gameId: 'g',
                code: GUEST.replace("'bad', ", ''),
                inputs: [path.join(first.dir, 'input.bin')],
                pick: 'files',
                outDir: first.out,
            },
            { onEvent: () => {}, isCancelled: () => false, log: () => {} },
            { parallel: { count: 4, spawn } },
        );
        expect(result).toMatchObject({ built: 0, upToDate: 2 });
        expect(spawned).toBe(0);
    });

    /* Regression: on the PC one MM map ran its sandbox out of memory, which switched the
     * sandbox off, and the 79 assets after it failed with "switched off". */
    it('gives the next asset a fresh sandbox after one breaks a sandbox limit', async () => {
        const deep = GUEST.replace("['a', 'bad', 'c']", "['a', 'deep', 'c']").replace(
            "if (id === 'bad') throw new Error('malformed');",
            "if (id === 'deep') { const down = n => down(n + 1) + 1; down(0); }",
        );
        const { result, events } = await run({ code: deep });
        expect(result).toEqual({
            built: 2,
            upToDate: 0,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(events.find(e => e.kind === 'failed')).toMatchObject({
            id: 'deep',
            error: expect.stringMatching(/maximum call stack/i),
        });
    });

    /* manifest.json is written by every run: only a whole one says the maps are built */
    it('records a build time only for a run with nothing failed or cancelled', async () => {
        const dir = tmp();
        const { out } = await run({ dir });
        /* a failed first run records no time, but does say the last build failed (SETTINGS-140) */
        expect(readMapsBuilt(out, ASSET_CODE)).toEqual({
            state: 'none',
            lastBuildFailed: true,
            someBuilt: true,
        });
        await run({ dir, code: WHOLE_GUEST });
        const built = readMapsBuilt(out, ASSET_CODE);
        expect(built).toMatchObject({ state: 'built' });
        expect(built).not.toHaveProperty('lastBuildFailed');
        await run({ dir, code: GUEST.replace("id === 'bad'", "id === 'a'"), input: [7] });
        /* the time and code are kept; only the failure flag is new */
        expect(readMapsBuilt(out, ASSET_CODE)).toEqual({ ...built, lastBuildFailed: true });
    });

    it('MAP-85: the record that a run began is on disk before the first part is built, and gone when it ends', async () => {
        const seen: Array<string | null> = [];
        const { out } = await run({
            code: WHOLE_GUEST,
            onEvent: (e, dir) => {
                if (e.kind !== 'started') return;
                const file = path.join(dir, '.last-build.json');
                seen.push(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
            },
        });
        expect(seen[0]).toMatch(/"started"/);
        expect(fs.readFileSync(path.join(out, '.last-build.json'), 'utf8')).not.toMatch(
            /"started"/,
        );
        expect(readMapsBuilt(out, ASSET_CODE)).toMatchObject({ state: 'built' });
    });

    describe('SETTINGS-46: records the asset code only when all of the maps came from it', () => {
        const OTHER: AssetCode = { ...ASSET_CODE, version: '2.0.0', sha256: 'd'.repeat(64) };
        const codeAfter = (out: string) => {
            const maps = readMapsBuilt(out, OTHER);
            return maps.state === 'none' ? null : maps.code;
        };

        it('a whole run, and a partial run into an empty folder', async () => {
            expect(codeAfter((await run({ code: WHOLE_GUEST, assetCode: OTHER })).out)).toEqual({
                state: 'current',
            });
            const partial = await run({ code: WHOLE_GUEST, assetCode: OTHER, partial: true });
            expect(codeAfter(partial.out)).toEqual({ state: 'current' });
        });

        it('not a partial run over maps listed only in the assets index', async () => {
            const dir = tmp();
            fs.mkdirSync(path.join(dir, 'out'));
            fs.writeFileSync(path.join(dir, 'out', 'assets-manifest.json'), '{}');
            await run({ dir, code: WHOLE_GUEST, assetCode: OTHER, partial: true });
            expect(codeAfter(path.join(dir, 'out'))).toEqual({ state: 'older', builtWith: null });
        });

        it('a partial run that rebuilt every map other code built', async () => {
            const dir = tmp();
            await run({ dir, code: WHOLE_GUEST });
            const partial = await run({
                dir,
                code: WHOLE_GUEST,
                assetCode: OTHER,
                partial: true,
                input: [7],
            });
            /* every part rebuilt, and nothing of the other code left: this code's (SETTINGS-190) */
            expect(partial.result).toMatchObject({ built: 3, failed: 0, cancelled: false });
            expect(codeAfter(path.join(dir, 'out'))).toEqual({ state: 'current' });
        });

        it('not a failed run over maps other code built', async () => {
            const dir = tmp();
            await run({ dir, code: WHOLE_GUEST });
            const older = {
                state: 'older',
                builtWith: { pluginId: 'p', name: 'P', version: '1.0.0' },
            };
            await run({ dir, assetCode: OTHER, input: [8] });
            expect(codeAfter(path.join(dir, 'out'))).toEqual(older);
            await run({ dir, code: WHOLE_GUEST, assetCode: OTHER, input: [9] });
            expect(codeAfter(path.join(dir, 'out'))).toEqual({ state: 'current' });
        });
    });

    describe("SETTINGS-190: a retry that keeps this code's parts after a failed one records the code", () => {
        const OTHER: AssetCode = { ...ASSET_CODE, version: '2.0.0', sha256: 'd'.repeat(64) };
        const codeAfter = (out: string) => {
            const maps = readMapsBuilt(out, OTHER);
            return maps.state === 'none' ? null : maps.code;
        };
        const stampsFile = (out: string) => path.join(out, '.extract-stamps.json');

        /* A first run in which part "bad" ran out of time: all parts built, then "bad"'s stamp is
         * failed (an empty key) and the record says a failed run, with no code recorded. */
        async function afterOnePartFailed(opts: { partial: boolean; recordedCode?: AssetCode }) {
            const dir = tmp();
            const first = await run({ dir, code: WHOLE_GUEST, assetCode: OTHER, ...opts });
            const stamps = JSON.parse(fs.readFileSync(stampsFile(first.out), 'utf8'));
            stamps.assets.bad.key = '';
            fs.writeFileSync(stampsFile(first.out), JSON.stringify(stamps));
            const record = path.join(first.out, '.last-build.json');
            const written = JSON.parse(fs.readFileSync(record, 'utf8'));
            const { builtWith: _forgotten, ...rest } = written;
            const kept = opts.recordedCode ? { ...rest, builtWith: opts.recordedCode } : rest;
            fs.writeFileSync(
                record,
                JSON.stringify({ ...kept, lastRun: { outcome: 'failed', sha256: 'd'.repeat(64) } }),
            );
            return { dir, out: first.out };
        }

        it("one part failed, the retry keeps the others and builds it: the maps are this code's", async () => {
            const { dir, out } = await afterOnePartFailed({ partial: true });
            const retry = await run({ dir, code: WHOLE_GUEST, assetCode: OTHER, partial: true });
            expect(retry.result).toMatchObject({ built: 1, upToDate: 2, failed: 0 });
            expect(codeAfter(out)).toEqual({ state: 'current' });
        });

        /* three parts, each building the map of the place it names; `ids` are the ones listed */
        const places = (ids: string[]) => `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ${JSON.stringify(ids)}.map(id => ({ id, label: id, locations: [id] })),
        notes: [],
    }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        { kind: 'location', id, location: { name: id, map: { viewBox: [1, 1], layers: [{
            id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
        }] } } },
    ]),
};`;
        const ALL = ['m1', 'm2', 'm3'];
        /* maps another code built earlier, the record saying so */
        function olderMaps(dir: string, out: string) {
            const record = path.join(out, '.last-build.json');
            const written = JSON.parse(fs.readFileSync(record, 'utf8'));
            fs.writeFileSync(
                record,
                JSON.stringify({
                    ...written,
                    builtWith: ASSET_CODE,
                    lastRun: { outcome: 'failed', sha256: 'd'.repeat(64) },
                }),
            );
            return dir;
        }

        it('two partial runs over maps no stamp covers (stamps older or deleted) leave the earlier record', async () => {
            const first = await run({ code: places(ALL), assetCode: OTHER });
            olderMaps(first.dir, first.out);
            /* the stamps went (an older file reads as none): the maps are listed, none stamped */
            fs.rmSync(stampsFile(first.out));
            const one = await run({
                dir: first.dir,
                code: places(['m1']),
                assetCode: OTHER,
                partial: true,
            });
            expect(one.result).toMatchObject({ built: 1, upToDate: 0 });
            const two = await run({
                dir: first.dir,
                code: places(['m1']),
                assetCode: OTHER,
                partial: true,
            });
            expect(two.result).toMatchObject({ built: 0, upToDate: 1 });
            expect(codeAfter(first.out)).toEqual({
                state: 'older',
                builtWith: { pluginId: 'p', name: 'P', version: '1.0.0' },
            });
        });

        /* The listing is part of the code, and so of the run key: a real run never leaves a stamp of
         * its own key for a part it did not list. So the stamp of such a part is made by hand, a
         * copy of a listed part's with the id of one the run lists no more. */
        async function withUnlistedStamp(key: string | null) {
            const first = await run({ code: places(ALL), assetCode: OTHER });
            olderMaps(first.dir, first.out);
            const stamps = JSON.parse(fs.readFileSync(stampsFile(first.out), 'utf8'));
            stamps.assets.gone = { ...stamps.assets.m3, ...(key ? { key } : {}) };
            fs.writeFileSync(stampsFile(first.out), JSON.stringify(stamps));
            const retry = await run({
                dir: first.dir,
                code: places(ALL),
                assetCode: OTHER,
                partial: true,
            });
            expect(retry.result).toMatchObject({ built: 0, upToDate: 3, failed: 0 });
            return codeAfter(first.out);
        }

        it('a part this run did not list, stamped by this same code, counts: the retry records it', async () => {
            expect(await withUnlistedStamp(null)).toEqual({ state: 'current' });
        });

        it('a part this run did not list, stamped by another code, keeps the earlier record', async () => {
            expect(await withUnlistedStamp('e'.repeat(64))).toEqual({
                state: 'older',
                builtWith: { pluginId: 'p', name: 'P', version: '1.0.0' },
            });
        });

        it('a retry in which a part fails again records nothing new', async () => {
            const { dir, out } = await afterOnePartFailed({ partial: true });
            const retry = await run({ dir, code: GUEST, assetCode: OTHER, partial: true });
            expect(retry.result).toMatchObject({ failed: 1 });
            expect(codeAfter(out)).toEqual({ state: 'older', builtWith: null });
        });

        it('a partial run by another code that rebuilt every part records it', async () => {
            const { dir, out } = await afterOnePartFailed({ partial: true });
            const retry = await run({
                dir,
                code: WHOLE_GUEST.replace('listAssets', 'listAssets /* another code */'),
                assetCode: OTHER,
                partial: true,
            });
            expect(retry.result).toMatchObject({ upToDate: 0, built: 3, failed: 0 });
            expect(codeAfter(out)).toEqual({ state: 'current' });
        });

        it('a partial run that rebuilt all its own parts beside a map it does not list keeps the earlier record', async () => {
            const first = await run({ code: places(ALL) });
            const partial = await run({
                dir: first.dir,
                code: places(ALL.slice(1)),
                assetCode: OTHER,
                partial: true,
            });
            expect(partial.result).toMatchObject({ upToDate: 0, built: 2, failed: 0 });
            expect(codeAfter(first.out)).toEqual({
                state: 'older',
                builtWith: { pluginId: 'p', name: 'P', version: '1.0.0' },
            });
        });
    });

    it('stops between assets when cancelled, still writing the indexes', async () => {
        const { result, out } = await run({ cancelAfter: 1 });
        expect(result).toEqual({
            built: 1,
            upToDate: 0,
            failed: 0,
            cancelled: true,
            undeclaredPinCategories: [],
        });
        expect(fs.existsSync(path.join(out, 'assets-manifest.json'))).toBe(true);
    });

    it('gives the guest no paths and refuses reads past a file or over the limit', async () => {
        const code = GUEST.replace(
            'new Uint8Array(__gsAssetsHost.inputRead(files[0].handle, 0, 1))[0]',
            "(() => { try { __gsAssetsHost.inputRead(files[0].handle, 2, 5); return 'read'; } catch (e) { return 'refused ' + JSON.stringify(Object.keys(files[0])); } })()",
        );
        const { events } = await run({ code });
        expect(events[0]).toMatchObject({
            notes: ['first byte refused ["handle","name","size"], picked files'],
        });
    });

    it('skips what an earlier run built from the same code and inputs, keeping its outputs', async () => {
        const first = await run();
        const again = await run({ dir: first.dir });
        /* "bad" failed last time, so it's tried again; what's up to date is reported first, as
         * soon as the stamps are read, then the builds (which may run on several threads) */
        expect(again.result).toEqual({
            built: 0,
            upToDate: 2,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(again.events.map(e => e.kind)).toEqual([
            'listed',
            'upToDate',
            'upToDate',
            'started',
            'failed',
        ]);
        expect(
            JSON.parse(fs.readFileSync(path.join(again.out, 'assets-manifest.json'), 'utf8')).navs,
        ).toEqual(['a', 'c']);
    });

    it("SETTINGS-149: a listing that throws ends the job with one fixed sentence, never the plugin's own words", async () => {
        const code = GUEST.replace(
            'const files = JSON.parse(inputs);',
            "throw new Error('not a zip archive (no end of central directory)');",
        );
        const failure = await run({ code }).then(
            () => null,
            (e: unknown) => e,
        );
        expect(failure).toBeInstanceOf(Error);
        expect(failure instanceof Error && failure.message).toBe(LISTING_FAILED);
        expect(isListingFailed(failure)).toBe(true);
    });

    /* a folder with no file the plugin recognises (EmuDeck's placeholder ~/Emulation/roms/n64)
     * lists nothing: on 2026-12-06 that run counted as complete and emptied Super Mario 64's
     * manifest.json and labels, blanking a map the player had built */
    it('leaves what earlier runs built untouched when the listing finds nothing', async () => {
        const code = GUEST.replace(
            "assets: ['a', 'bad', 'c']",
            "assets: first === 0 ? [] : ['a', 'bad', 'c']",
        ).replace(
            "return JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }]);",
            "return JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }, { kind: 'notes', id, json: '{}' }]);",
        );
        const first = await run({ code });
        expect(first.result.built).toBe(2);
        const files = (out: string) =>
            Object.fromEntries(
                fs
                    .readdirSync(out, { recursive: true, withFileTypes: true })
                    .filter(e => e.isFile())
                    .map(e => {
                        const file = path.join(e.parentPath, e.name);
                        return [path.relative(out, file), fs.readFileSync(file, 'utf8')];
                    }),
            );
        const before = files(first.out);
        expect(Object.keys(before)).toContain(path.join('notes', 'a.json'));
        const empty = await run({ code, dir: first.dir, input: [0] });
        expect(empty.result).toEqual({
            built: 0,
            upToDate: 0,
            failed: 0,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(files(empty.out)).toEqual(before);
    });

    /* the text from the guest to the file: an object's number-like keys keep their order */
    it('writes a notes output verbatim, and keeps it while it is up to date', async () => {
        const json = '{"10":1,"3":2}';
        const code = GUEST.replace(
            "return JSON.stringify([{ kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } }]);",
            `return JSON.stringify([{ kind: 'notes', id, json: ${JSON.stringify(json)} }]);`,
        );
        const first = await run({ code });
        expect(first.result).toEqual({
            built: 2,
            upToDate: 0,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        const notes = (out: string, id: string) =>
            fs.readFileSync(path.join(out, 'notes', `${id}.json`), 'utf8');
        expect(notes(first.out, 'a')).toBe(json);
        const again = await run({ code, dir: first.dir });
        expect(again.result).toEqual({
            built: 0,
            upToDate: 2,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
        expect(notes(again.out, 'c')).toBe(json);
    });

    it('rebuilds everything when an input file or the plugin code changes', async () => {
        const first = await run();
        expect((await run({ dir: first.dir, input: [43, 1, 2] })).result.built).toBe(2);
        expect(
            (await run({ dir: first.dir, input: [43, 1, 2], code: `${GUEST}\n` })).result.built,
        ).toBe(2);
        expect(
            (await run({ dir: first.dir, input: [43, 1, 2], code: `${GUEST}\n` })).result.upToDate,
        ).toBe(2);
    });

    it('finishes what a cancelled run left', async () => {
        const first = await run({ cancelAfter: 1 });
        expect((await run({ dir: first.dir })).result).toEqual({
            built: 1,
            upToDate: 1,
            failed: 1,
            cancelled: false,
            undeclaredPinCategories: [],
        });
    });

    /* Review fixes: a stamp is only good while its files are there, and for the same core. */
    it('rebuilds an asset whose files were deleted, or after a core upgrade', async () => {
        const first = await run();
        fs.rmSync(path.join(first.out, 'navs', 'a.json'));
        expect((await run({ dir: first.dir })).result).toMatchObject({ built: 1, upToDate: 1 });
        fs.rmSync(path.join(first.out, 'assets-manifest.json'));
        expect((await run({ dir: first.dir })).result).toMatchObject({ built: 2, upToDate: 0 });
        expect((await run({ dir: first.dir, coreVersion: 'next' })).result).toMatchObject({
            built: 2,
        });
    });

    /* Review fixes: a skipped asset relied on the earlier index to stay listed, and entries were
     * never removed. Each stamp now carries its asset's entries; a complete run lists exactly the
     * plugin's current assets. */
    describe('the asset index', () => {
        const navs = (out: string): unknown =>
            JSON.parse(fs.readFileSync(path.join(out, 'assets-manifest.json'), 'utf8')).navs;
        const listing = (ids: string[]) => GUEST.replace("['a', 'bad', 'c']", JSON.stringify(ids));

        /* a cartridge builds a Zelda port's icons but not its maps: a build from it must not
         * drop the maps an archive build made (the review of OoT's cartridge icons, 2026-12-10) */
        it('drops nothing an earlier run built when the run is from a partial source', async () => {
            const first = await run({ code: listing(['a', 'c']) });
            expect(navs(first.out)).toEqual(['a', 'c']);
            const part = await run({
                code: listing(['c']),
                dir: first.dir,
                input: [1],
                partial: true,
            });
            expect(navs(part.out)).toEqual(['a', 'c']);
            const whole = await run({ code: listing(['c']), dir: first.dir, input: [2] });
            expect(navs(whole.out)).toEqual(['c']);
        });

        it('keeps up-to-date assets listed when another tool overwrote the index', async () => {
            const first = await run();
            fs.writeFileSync(path.join(first.out, 'assets-manifest.json'), '{}');
            const again = await run({ dir: first.dir });
            expect(again.result).toMatchObject({ upToDate: 2 });
            expect(navs(again.out)).toEqual(['a', 'c']);
        });

        it("keeps a failed asset's last good build listed", async () => {
            const allGood = GUEST.replace("if (id === 'bad') throw new Error('malformed');", '');
            const first = await run({ code: allGood });
            expect(navs(first.out)).toEqual(['a', 'bad', 'c']);
            const again = await run({ dir: first.dir });
            expect(again.result).toMatchObject({ built: 2, failed: 1 });
            expect(navs(again.out)).toEqual(['a', 'bad', 'c']);
        });

        /* Review fix: after the stamps upgrade nothing recorded the entries, so a complete run
         * dropped a good asset that happened to fail. */
        it("keeps the earlier index on a run with older stamps, where entries aren't known", async () => {
            const allGood = GUEST.replace("if (id === 'bad') throw new Error('malformed');", '');
            const first = await run({ code: allGood });
            fs.writeFileSync(
                path.join(first.out, '.extract-stamps.json'),
                '{"schemaVersion":2,"assets":{}}',
            );
            const again = await run({ dir: first.dir });
            expect(again.result).toMatchObject({ failed: 1 });
            expect(navs(again.out)).toEqual(['a', 'bad', 'c']);
        });

        it('drops an asset the plugin no longer lists', async () => {
            const first = await run();
            const again = await run({ dir: first.dir, code: listing(['a']) });
            expect(navs(again.out)).toEqual(['a']);
        });
    });

    describe('ASSETS-78: a build with a failed part drops nothing an earlier build made', () => {
        const OTHER: AssetCode = { ...ASSET_CODE, version: '2.0.0', sha256: 'd'.repeat(64) };
        /* each part builds a place and its map picture, chapter titles, a list and a route */
        const guest = (ids: string[], failing: string | null) => `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ${JSON.stringify(ids)}.map(id => ({ id, label: id })), notes: [] }),
    buildAsset: (gameId, id) => {
        if (id === ${JSON.stringify(failing)}) throw new Error('malformed');
        return JSON.stringify([
            { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
            { kind: 'location', id, location: { name: id, map: { viewBox: [1, 1], layers: [{
                id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
                affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
                landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
            }] } } },
            { kind: 'labels', id, missions: {} },
            { kind: 'notes', id, json: '{}' },
            { kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } },
        ]);
    },
};`;
        const json = (out: string, file: string) => {
            const written: Record<string, unknown> = JSON.parse(
                fs.readFileSync(path.join(out, file), 'utf8'),
            );
            return written;
        };
        const kept = (out: string) => ({
            places: Object.keys(json(out, 'manifest.json').locations as object),
            routes: json(out, 'assets-manifest.json').navs,
            titles: fs.readdirSync(path.join(out, 'labels')).sort(),
            lists: fs.readdirSync(path.join(out, 'notes')).sort(),
        });
        const all = (ids: string[]) => ({
            places: ids,
            routes: ids,
            titles: ids.map(id => `${id}.json`),
            lists: ids.map(id => `${id}.json`),
        });

        it('keeps what it did not list, run again adds nothing, and the next clean build drops it', async () => {
            const dir = tmp();
            const first = await run({ dir, code: guest(['a', 'b', 'c'], null) });
            expect(kept(first.out)).toEqual(all(['a', 'b', 'c']));

            const failing = { dir, code: guest(['a', 'b'], 'b'), assetCode: OTHER };
            const second = await run(failing);
            expect(second.result).toMatchObject({ built: 1, failed: 1 });
            expect(kept(second.out)).toEqual(all(['a', 'b', 'c']));
            /* the maps are still the earlier code's, not called this one's */
            expect(readMapsBuilt(second.out, OTHER)).toMatchObject({
                lastBuildFailed: true,
                code: { state: 'older', builtWith: { version: '1.0.0' } },
            });

            const index = json(second.out, 'manifest.json');
            expect((await run(failing)).result).toMatchObject({ upToDate: 1, failed: 1 });
            expect(json(second.out, 'manifest.json')).toEqual(index);
            expect(kept(second.out)).toEqual(all(['a', 'b', 'c']));

            const clean = await run({ dir, code: guest(['a', 'b'], null), assetCode: OTHER });
            expect(clean.result).toMatchObject({ failed: 0 });
            expect(kept(clean.out)).toEqual(all(['a', 'b']));
            expect(readMapsBuilt(clean.out, OTHER)).toMatchObject({ code: { state: 'current' } });
        });
    });

    describe('ASSETS-79: walk data found bad after the lists are written drops nothing an earlier build made', () => {
        const OTHER: AssetCode = { ...ASSET_CODE, version: '2.0.0', sha256: 'e'.repeat(64) };
        /* each part is a place of one floor named for it, with a walk graph; the `bad` part's stairs lead to a floor it lacks */
        const guest = (ids: string[], bad: string | null) => `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ${JSON.stringify(ids)}.map(id => ({ id, label: id })), notes: [] }),
    buildAsset: (gameId, id) => {
        const area = { floor: 0, loops: [[0, 0, 10, 0, 10, 10, 0, 10]] };
        const to = id === ${JSON.stringify(bad)} ? 'cellar' : id;
        const stairs = { from: 0, to: 0, toLayer: to, a: [5, 0], b: [5, 10], kind: 'walk', dest: [2, 5] };
        return JSON.stringify([
            { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
            { kind: 'location', id, location: { name: id, map: { viewBox: [1, 1], layers: [{
                id, name: id, priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
                affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
                landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
            }] } } },
            { kind: 'nav', id, graph: { schemaVersion: 1, areas: [area], links: [stairs] } },
        ]);
    },
};`;
        const places = (out: string) =>
            Object.keys(
                LocalManifestSchema.parse(
                    JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')),
                ).locations,
            ).sort();

        it('keeps the earlier places when this run fails a part on its walk data, and the next clean build drops them', async () => {
            const dir = tmp();
            const first = await run({ dir, code: guest(['a', 'b', 'c'], null) });
            expect(places(first.out)).toEqual(['a', 'b', 'c']);

            const second = await run({ dir, code: guest(['a', 'b'], 'b'), assetCode: OTHER });
            expect(second.result).toMatchObject({ failed: 1 });
            expect(places(second.out)).toEqual(['a', 'b', 'c']);
            expect(readMapsBuilt(second.out, OTHER)).toMatchObject({ lastBuildFailed: true });

            const clean = await run({ dir, code: guest(['a', 'b'], null), assetCode: OTHER });
            expect(clean.result).toMatchObject({ failed: 0 });
            expect(places(clean.out)).toEqual(['a', 'b']);
        });

        it('fails, in a build of some parts, only the parts asked for', async () => {
            const dir = tmp();
            const whole = await run({ dir, code: guest(['a', 'b'], 'b') });
            expect(whole.result).toMatchObject({ failed: 1 });

            const good = await run({
                dir,
                code: guest(['a', 'b'], 'b'),
                coreVersion: 'next',
                onlyParts: ['a'],
                partial: true,
            });
            expect(good.result).toMatchObject({ built: 1, failed: 0 });

            const bad = await run({
                dir,
                code: guest(['a', 'b'], 'b'),
                coreVersion: 'next',
                onlyParts: ['b'],
                partial: true,
            });
            expect(bad.result).toMatchObject({ built: 0, failed: 1 });
        });
    });

    describe("ASSETS-79: the walk data judged is the run's own, not what the index still holds of an earlier build", () => {
        const NEXT: AssetCode = { ...ASSET_CODE, version: '2.0.0', sha256: 'e'.repeat(64) };
        /* one place of floors x and y; version 1: x has two areas and y links to x's second; version 2: x has one area and y has no walk data */
        const place = (version: 1 | 2, badLink = false) => `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: [{ id: 'p', label: 'p' }], notes: [] }),
    buildAsset: () => {
        const area = { floor: 0, loops: [[0, 0, 10, 0, 10, 10, 0, 10]] };
        const link = (toLayer, to) => ({ from: 0, to, toLayer, a: [5, 0], b: [5, 10], kind: 'walk', dest: [2, 5] });
        const floor = id => ({ id, name: id, priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['a', 'b', 'c'].map(l => ({ id: l, label: l, world: [0, 0, 0] })) });
        const plan = id => ({ kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } });
        const x = { schemaVersion: 1, areas: ${version === 1 ? '[area, area]' : '[area]'}, links: [${badLink ? "link('y', 5)" : ''}] };
        const y = { schemaVersion: 1, areas: [area], links: [link('x', 1)] };
        return JSON.stringify([
            plan('x'), plan('y'),
            { kind: 'location', id: 'p', location: { name: 'p', map: { viewBox: [1, 1], layers: [floor('x'), floor('y')] } } },
            { kind: 'nav', id: 'x', graph: x },
            ${version === 1 ? "{ kind: 'nav', id: 'y', graph: y }," : ''}
        ]);
    },
};`;

        it("builds clean when an upgrade drops the walk data of a floor that linked to one of the earlier build's areas", async () => {
            const dir = tmp();
            const first = await run({ dir, code: place(1) });
            expect(first.result).toMatchObject({ failed: 0 });

            const second = await run({ dir, code: place(2), assetCode: NEXT });
            expect(second.result).toMatchObject({ failed: 0 });
            expect(readMapsBuilt(second.out, NEXT)).toMatchObject({
                state: 'built',
                code: { state: 'current' },
            });
        });

        it('still fails the part that writes a bad graph of its own, and keeps the earlier maps', async () => {
            const dir = tmp();
            await run({ dir, code: place(1) });
            const second = await run({ dir, code: place(2, true), assetCode: NEXT });
            expect(second.result).toMatchObject({ failed: 1 });
            expect(readMapsBuilt(second.out, NEXT)).toMatchObject({ lastBuildFailed: true });
            const index: unknown = JSON.parse(
                fs.readFileSync(path.join(second.out, 'assets-manifest.json'), 'utf8'),
            );
            expect(index).toMatchObject({ navs: expect.arrayContaining(['x', 'y']) });
        });
    });

    describe('ASSETS-80: a build asked for some parts builds those and nothing else', () => {
        const PARTS = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ['a', 'b', 'c'].map(id => ({ id, label: id })), notes: [] }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        { kind: 'location', id, location: { name: id, map: { viewBox: [1, 1], layers: [{
            id: 'floor-' + id, name: 'Floor', priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
        }] } } },
    ]),
};`;
        const built = (events: JobEvent[]) =>
            events.flatMap(event => (event.kind === 'built' ? [event.id] : []));

        it('builds only the parts named, counts only them, and drops none an earlier build made', async () => {
            const dir = tmp();
            await run({ dir, code: PARTS });
            const asked = await run({
                dir,
                code: PARTS,
                coreVersion: 'next',
                assetCode: { ...ASSET_CODE, version: '2.0.0', sha256: 'f'.repeat(64) },
                onlyParts: ['b'],
                partial: true,
            });
            expect(built(asked.events)).toEqual(['b']);
            expect(asked.events.find(event => event.kind === 'listed')).toMatchObject({ total: 1 });
            expect(asked.result).toMatchObject({ built: 1, upToDate: 0, failed: 0 });
            const index: unknown = JSON.parse(
                fs.readFileSync(path.join(asked.out, 'manifest.json'), 'utf8'),
            );
            expect(Object.keys(LocalManifestSchema.parse(index).locations).sort()).toEqual([
                'a',
                'b',
                'c',
            ]);
        });

        it('builds a part that draws the floorplan of a part not asked for, which is up to date, and says which part to add when it is not', async () => {
            /* part a writes the floorplan `fp`; part b is a place whose floor draws it, and writes a floorplan of its own */
            const DRAWS = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: ['a', 'b'].map(id => ({ id, label: id })), notes: [] }),
    buildAsset: (gameId, id) => JSON.stringify(id === 'a'
        ? [{ kind: 'floorplan', id: 'fp', drawing: { width: 1, height: 1, background: '#000000', layers: [] } }]
        : [
            { kind: 'floorplan', id: 'fb', drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
            { kind: 'location', id: 'b', location: { name: 'b', map: { viewBox: [1, 1], layers: [{
                id: 'floor-b', name: 'Floor', priority: 0, rooms: [], svg: 'maps/fp.svg',
                affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
                landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
            }] } } },
        ]),
};`;
            const dir = tmp();
            const first = await run({ dir, code: DRAWS });
            expect(first.result).toMatchObject({ built: 2, failed: 0 });
            fs.rmSync(path.join(first.out, 'maps', 'fb.svg'));
            const alone = await run({ dir, code: DRAWS, onlyParts: ['b'], partial: true });
            expect(alone.result).toMatchObject({ built: 1, upToDate: 0, failed: 0 });

            fs.rmSync(path.join(first.out, 'maps', 'fb.svg'));
            fs.rmSync(path.join(first.out, 'maps', 'fp.svg'));
            const missing = await run({ dir, code: DRAWS, onlyParts: ['b'], partial: true });
            expect(missing.result).toMatchObject({ built: 0, failed: 1 });
            expect(missing.events.find(event => event.kind === 'failed')).toMatchObject({
                kind: 'failed',
                error: expect.stringContaining('name the parts'),
            });
        });

        it('does not record a game built when the parts asked for are not all of it', async () => {
            const dir = tmp();
            const asked = await run({ dir, code: PARTS, onlyParts: ['b'], partial: true });
            expect(asked.result).toMatchObject({ built: 1, failed: 0 });
            expect(readMapsBuilt(asked.out, ASSET_CODE)).toMatchObject({ state: 'none' });
        });

        it('records it built once the stamps cover every part the plugin lists', async () => {
            const dir = tmp();
            await run({ dir, code: PARTS, onlyParts: ['a', 'b'], partial: true });
            const last = await run({ dir, code: PARTS, onlyParts: ['c'], partial: true });
            expect(last.result).toMatchObject({ built: 1, upToDate: 0, failed: 0 });
            expect(readMapsBuilt(last.out, ASSET_CODE)).toMatchObject({
                state: 'built',
                code: { state: 'current' },
            });
        });

        it('refuses a part the plugin does not list, naming it, and writes nothing', async () => {
            const dir = tmp();
            await expect(run({ dir, code: PARTS, onlyParts: ['b', 'nope'] })).rejects.toThrow(
                /nope/,
            );
            expect(fs.existsSync(path.join(dir, 'out', 'manifest.json'))).toBe(false);
        });
    });

    it('treats stamps from an earlier version as none', async () => {
        const first = await run();
        fs.writeFileSync(
            path.join(first.out, '.extract-stamps.json'),
            '{"schemaVersion":1,"assets":{"a":"k"}}',
        );
        expect((await run({ dir: first.dir })).result).toMatchObject({ built: 2, upToDate: 0 });
    });
});

describe('pin categories', () => {
    /* one map whose pins are a key, a secret and one with no category */
    const PIN_GUEST = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: [{ id: 'm1', label: 'M1' }], notes: [] }),
    buildAsset: () => {
        const pin = (id, category) => ({ id, label: id.toUpperCase(), world: [0, 0, 0], category });
        return JSON.stringify([
            { kind: 'floorplan', id: 'm1', drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
            { kind: 'location', id: 'm1', location: { name: 'M1', map: { viewBox: [1, 1], layers: [{
                id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/m1.svg',
                affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
                landmarks: [pin('a', 'keys'), pin('b', 'secrets'), pin('c')],
            }] } } },
        ]);
    },
};`;
    const category = (id: string) => ({ id, label: id, shownByDefault: true });
    const location = (id: string, pinCategory: string) => ({
        name: id,
        map: {
            viewBox: [1, 1],
            layers: [
                {
                    id: 'floor',
                    name: 'Floor',
                    priority: 0,
                    rooms: [],
                    svg: `maps/${id}.svg`,
                    affine: [1, 0, 0, 0, 1, 0],
                    headingOffsetDeg: 0,
                    headingSign: 1,
                    landmarks: ['x', 'y', 'z'].map(p => ({
                        id: p,
                        label: p,
                        world: [0, 0, 0],
                        category: pinCategory,
                    })),
                },
            ],
        },
    });
    const pinsWritten = (out: string) =>
        LocalManifestSchema.parse(
            JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')),
        ).locations.m1?.map?.layers[0]?.landmarks;

    it.each<[string, DeclaredPinCategories, string[]]>([
        ['every category declared', [category('keys'), category('secrets')], []],
        ['one undeclared', [category('keys')], ['secrets']],
        ['a pack declaring none', [], ['keys', 'secrets']],
        ['no pack', 'no pack', ['keys', 'secrets']],
    ])('%s: writes the map and reports each undeclared category', async (_, declared, missing) => {
        const { result, out } = await run({ code: PIN_GUEST, pinCategories: declared });
        expect(result).toMatchObject({ built: 1, failed: 0 });
        expect(pinsWritten(out)).toHaveLength(3);
        expect(result.undeclaredPinCategories).toEqual(
            missing.map(c => ({
                from: 'current',
                line: expect.stringMatching(`^g: 1 pin in category "${c}"`) as unknown,
            })),
        );
    });

    it('names the pin, and still reports it once the map is up to date', async () => {
        const first = await run({ code: PIN_GUEST, pinCategories: [category('keys')] });
        expect(first.result.undeclaredPinCategories[0]?.line).toContain(
            '(first: "B" (b) in m1/floor)',
        );
        const again = await run({
            dir: first.dir,
            code: PIN_GUEST,
            pinCategories: [category('keys')],
        });
        expect(again.result).toMatchObject({ built: 0, upToDate: 1 });
        /* kept as up to date: the same asset code built it, so it's still the pack's to fix */
        expect(again.result.undeclaredPinCategories).toMatchObject([{ from: 'current' }]);
    });

    /* Review fix: a map an older release built, kept by a run without stamps, was blamed on the
     * current pack's catalogue (a renamed category, say). */
    it("tells a map an earlier build left apart from this plugin's own", async () => {
        const dir = tmp();
        const out = path.join(dir, 'out');
        const seeded = { schemaVersion: 1, locations: { old: location('old', 'Buoys') } };
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(seeded));
        const declared = [category('keys'), category('secrets')];
        const { result } = await run({ dir, code: PIN_GUEST, pinCategories: declared });
        expect(pinsWritten(out)).toHaveLength(3);
        expect(result.undeclaredPinCategories).toEqual([
            {
                from: 'earlier build',
                line: expect.stringMatching(
                    /^g: 3 pins in category "Buoys".*in a map an earlier build left/,
                ) as unknown,
            },
        ]);
    });
});

describe('walk graphs across floors', () => {
    /* one place, two floors, each with a walk graph whose stairs lead to the other floor;
     * `TARGET` is where floor 2's stairs lead */
    const NAV_GUEST = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({ assets: [{ id: 'temple', label: 'Temple' }], notes: [] }),
    buildAsset: () => {
        const pin = id => ({ id, label: id, world: [0, 0, 0] });
        const floor = id => ({
            id, name: id, priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: [pin('a'), pin('b'), pin('c')],
        });
        const plan = id => ({ kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } });
        const area = { floor: 0, loops: [[0, 0, 10, 0, 10, 10, 0, 10]] };
        const stairs = toLayer => ({ from: 0, to: 0, toLayer, a: [5, 0], b: [5, 10], kind: 'walk', dest: [2, 5] });
        const nav = (id, toLayer) => ({ kind: 'nav', id, graph: { schemaVersion: 1, areas: [area], links: [stairs(toLayer)] } });
        return JSON.stringify([
            plan('f1'), plan('f2'),
            { kind: 'location', id: 'temple', location: { name: 'Temple', map: { viewBox: [1, 1], layers: [floor('f1'), floor('f2')] } } },
            nav('f1', 'f2'), nav('f2', 'TARGET'),
        ]);
    },
};`;

    it('MAP-12: writes a link to another floor as the plugin gave it', async () => {
        const { result, out } = await run({ code: NAV_GUEST.replace('TARGET', 'f1') });
        expect(result).toMatchObject({ built: 1, failed: 0 });
        const graph: unknown = JSON.parse(
            fs.readFileSync(path.join(out, 'navs', 'f1.json'), 'utf8'),
        );
        expect(graph).toMatchObject({ links: [{ to: 0, toLayer: 'f2', dest: [2, 5] }] });
    });

    it('MAP-14: fails the asset whose floor links to a floor the place lacks, naming the floor', async () => {
        const first = await run({ code: NAV_GUEST.replace('TARGET', 'cellar') });
        expect(first.result).toMatchObject({ built: 0, upToDate: 0, failed: 1 });
        expect(first.events.at(-1)).toMatchObject({
            kind: 'failed',
            id: 'temple',
            label: 'Temple',
            done: 1,
            total: 1,
            error: expect.stringContaining(
                'the walk data for floor "f2" of temple leads nowhere: floor "f2" link 0 leads to floor "cellar"',
            ) as unknown,
        });
        /* failed, so the next run builds it again instead of keeping it as up to date */
        const again = await run({ dir: first.dir, code: NAV_GUEST.replace('TARGET', 'cellar') });
        expect(again.result).toMatchObject({ built: 0, upToDate: 0, failed: 1 });
    });
});

describe('the current place first, and each place listed as its part lands', () => {
    /* three parts, each building the map of the place it names (listed as `locations`) */
    const PLACES = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ['m1', 'm2', 'm3'].map(id => ({ id, label: id.toUpperCase(), locations: [id] })),
        notes: [],
    }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        { kind: 'location', id, location: { name: id, map: { viewBox: [1, 1], layers: [{
            id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/' + id + '.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })),
        }] } } },
    ]),
};`;
    const listed = (out: string) =>
        Object.keys(
            LocalManifestSchema.parse(
                JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')),
            ).locations,
        );

    it('MAP-51: builds the part of the place the player is in first, the rest in their listed order', async () => {
        const order = async (firstLocation: string | null) => {
            const { events } = await run({ code: PLACES, firstLocation });
            return events.flatMap(e => (e.kind === 'started' ? [e.id] : []));
        };
        expect(await order('m3')).toEqual(['m3', 'm1', 'm2']);
        expect(await order('m2')).toEqual(['m2', 'm1', 'm3']);
        expect(await order(null)).toEqual(['m1', 'm2', 'm3']);
        expect(await order('nowhere')).toEqual(['m1', 'm2', 'm3']);
    });

    it("MAP-52: a place is in the index as soon as its part is stored, while the others have not been built, and the run's end lists them all", async () => {
        const seen: Array<{ built: string; listed: string[]; places: string[] }> = [];
        /* each part a second after the last: the lists are written once a second at most
         * (ASSETS-71), so this reads them as a part lands only on a clock that allows it */
        let ms = 0;
        const { out } = await run({
            code: PLACES,
            firstLocation: 'm2',
            now: () => (ms += 1000),
            onEvent: (e, dir) => {
                if (e.kind === 'built')
                    seen.push({ built: e.id, listed: listed(dir), places: e.locations });
            },
        });
        expect(seen).toEqual([
            { built: 'm2', listed: ['m2'], places: ['m2'] },
            { built: 'm1', listed: ['m1', 'm2'], places: ['m1'] },
            { built: 'm3', listed: ['m1', 'm2', 'm3'], places: ['m3'] },
        ]);
        expect(listed(out)).toEqual(['m1', 'm2', 'm3']);
    });

    it('ASSETS-73: a part held back by the once-a-second write is listed when the gap ends, with no later part, and the timer is cleared at the end', async () => {
        let ms = 0;
        const armed: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
        const later = (fn: () => void, wait: number) => {
            const timer = { fn, ms: wait, cancelled: false };
            armed.push(timer);
            return () => {
                timer.cancelled = true;
            };
        };
        const seen: Array<{ built: string; listed: string[] }> = [];
        let afterGap: string[] = [];
        await run({
            code: PLACES,
            firstLocation: 'm2',
            /* every part lands inside the gap of the one before */
            now: () => (ms += 100),
            later,
            onEvent: (e, dir) => {
                if (e.kind !== 'built') return;
                seen.push({ built: e.id, listed: listed(dir) });
                if (seen.length === 3) {
                    /* the last part has landed and none follows: the gap ends */
                    ms += 1000;
                    armed[0]?.fn();
                    afterGap = listed(dir);
                }
            },
        });
        expect(seen[1]?.listed).toEqual(['m2']);
        expect(seen[2]?.listed).toEqual(['m2']);
        expect(afterGap).toEqual(['m1', 'm2', 'm3']);
        /* one timer while parts are held back, not one a part, and none left armed */
        expect(armed[0]?.ms).toBeGreaterThan(0);
        expect(armed[0]?.ms).toBeLessThanOrEqual(1000);
        expect(armed.filter(t => !t.cancelled && t !== armed[0])).toEqual([]);
    });

    it('ASSETS-74: the page is told of a place only after the lists that name it are written, so its last word follows the list holding every part', async () => {
        let ms = 0;
        const armed: Array<() => void> = [];
        const timers: Array<() => void> = [];
        const said: string[][] = [];
        let out = '';
        const announcer = new AssetsAnnouncer(() => said.push(listed(out)), {
            now: () => ms,
            setTimer: fn => void timers.push(fn),
        });
        let built = 0;
        await run({
            code: PLACES,
            firstLocation: 'm2',
            now: () => ms,
            later: fn => {
                armed.push(fn);
                return () => {};
            },
            onEvent: (e, dir) => {
                out = dir;
                if (announcesAssets(e)) announcer.announce('g');
                if (e.kind !== 'built') return;
                built++;
                /* part A at 0 ms; B at 300 ms and C at 400 ms are held until the gap ends at 1000 */
                if (built === 1) ms = 300;
                if (built === 2) ms = 400;
                if (built === 3) {
                    ms = 500;
                    timers.splice(0).forEach(fn => fn());
                    ms = 1000;
                    armed[0]?.();
                }
            },
        });
        expect(said[0]).toEqual(['m2']);
        expect(said.at(-1)).toEqual(['m1', 'm2', 'm3']);
    });

    it('MAP-140: a part that lists walk data and no place says how many entries it listed, and a map part says none', async () => {
        const nav = await run({});
        const built = nav.events.flatMap(e => (e.kind === 'built' ? [e] : []));
        expect(built.map(e => [e.id, e.locations.length, e.entries])).toEqual([
            ['a', 0, 1],
            ['c', 0, 1],
        ]);
        const maps = await run({ code: PLACES });
        const places = maps.events.flatMap(e => (e.kind === 'built' ? [e.entries] : []));
        expect(places).toEqual([0, 0, 0]);
    });
});
