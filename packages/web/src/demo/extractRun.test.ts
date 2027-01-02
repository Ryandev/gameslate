import { loadQuickJs } from '@mabelguide/sdk/host';
import { describe, expect, it } from 'vitest';
import { createRunner, type JobDeps } from './extractRun.js';

/* one asset: a walk graph (text), a picture (bytes through emitBinary), and the first byte read
 * from the game's file as a note */
const GUEST = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: (gameId, inputs) => {
        const files = JSON.parse(inputs);
        const first = new Uint8Array(__gsAssetsHost.inputRead(files[0].handle, 0, 1))[0];
        return JSON.stringify({
            assets: [{ id: 'a', label: 'a' }, { id: 'bad', label: 'bad' }],
            notes: ['first byte ' + first + ' of ' + files[0].name],
        });
    },
    buildAsset: (gameId, id) => {
        if (id === 'bad') throw new Error('malformed');
        const pixels = __gsAssetsHost.emitBinary(new Uint8Array([9, 8, 7, 255]).buffer);
        return JSON.stringify([
            { kind: 'nav', id: 'a', graph: { schemaVersion: 1, areas: [], links: [] } },
            { kind: 'image', id: 'pic', width: 1, height: 1, pixels },
        ]);
    },
};`;

const deps: JobDeps = { loadQuickJs: () => loadQuickJs() };

const request = (over: object = {}) => ({
    pluginCode: GUEST,
    pluginId: 'p',
    gameId: 'g',
    inputs: [{ name: 'in.wad', bytes: new Uint8Array([42, 1, 2]).buffer }],
    quickJsWasm: new ArrayBuffer(1),
    ...over,
});

const level = (location: string) => ({ type: 'level', location });
type Parts = string[][];
const named = (ids: string[]) => {
    const place = (
        id: string,
    ) => `{ kind: 'location', id: '${id}', location: { name: '${id}', map: { viewBox: [1, 1], layers: [{
            id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/${id}.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })) }] } } }`;
    return `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ${JSON.stringify(ids)}.map(id => ({ id, label: id, locations: [id] })), notes: ['listed'] }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        ${ids.map(id => `id === '${id}' ? ${place(id)} :`).join(' ')} null,
    ]),
};`;
};

describe('the extraction the Worker runs', () => {
    it('DEMO-07: bytes in, the plugin run over them, text files as text and pictures as PNG bytes out; a failed asset is said', async () => {
        const files = new Map<string, string | Uint8Array>();
        const run = createRunner({ ...deps, onPart: f => f.forEach(([n, b]) => files.set(n, b)) });
        const opened = await run(request());
        expect(opened).toEqual({ type: 'opened', notes: ['first byte 42 of in.wad'] });
        /* DEMO-51: nothing is built until a place is asked for */
        expect(files.size).toBe(0);
        /* a plugin that names no places has everything built on the first ask */
        const reply = await run(level('anywhere'));
        expect(reply).toEqual({
            type: 'level',
            location: 'anywhere',
            matched: 2,
            built: 1,
            failed: [{ id: 'bad', error: expect.stringContaining('malformed') }],
        });
        const nav = files.get('navs/a.json');
        expect(typeof nav).toBe('string');
        expect(JSON.parse(String(nav))).toMatchObject({ schemaVersion: 1 });
        const picture = [...files].find(([name]) => name.endsWith('.png'))?.[1];
        expect(picture).toBeInstanceOf(Uint8Array);
        expect([...(picture as Uint8Array).subarray(0, 8)]).toEqual([
            137, 80, 78, 71, 13, 10, 26, 10,
        ]);
    });

    it('DEMO-36, DEMO-53: each asset through is reported, of those taken on', async () => {
        const seen: Array<[number, number]> = [];
        const run = createRunner({ ...deps, onProgress: (d, t) => seen.push([d, t]) });
        await run(request());
        await run(level('anywhere'));
        expect(seen).toEqual([
            [0, 2],
            [1, 2],
            [2, 2],
        ]);
    });

    it('DEMO-51: only the place asked for is built, the files of each part are reported as it lands with the index, a place no part names builds nothing, and a place asked for again is not built again', async () => {
        const parts: Parts = [];
        const run = createRunner({ ...deps, onPart: f => parts.push(f.map(([n]) => n)) });
        await run(request({ pluginCode: named(['m1', 'm2', 'm3']) }));
        expect(await run(level('m2'))).toMatchObject({ matched: 1, built: 1, failed: [] });
        expect(parts).toEqual([['assets-manifest.json', 'manifest.json', 'maps/m2.svg']]);
        expect(await run(level('title'))).toEqual({
            type: 'level',
            location: 'title',
            matched: 0,
            built: 0,
            failed: [],
        });
        expect(await run(level('m2'))).toMatchObject({ matched: 1, built: 0, failed: [] });
        expect(parts).toHaveLength(1);
        expect(await run(level('m1'))).toMatchObject({ built: 1 });
        expect(parts.map(p => p.at(-1))).toEqual(['maps/m2.svg', 'maps/m1.svg']);
    });

    it('MAP-651, DEMO-51: a part that names no place is built alone for the place of its own id', async () => {
        const run = createRunner(deps);
        await run(request());
        expect(await run(level('a'))).toMatchObject({ matched: 1, built: 1, failed: [] });
    });

    it('DEMO-07: a thrown error, a message of the wrong shape, a place asked for before the code is open and a sandbox that will not load are error replies', async () => {
        const failing: JobDeps = { loadQuickJs: () => Promise.reject(new Error('no wasm')) };
        expect(await createRunner(failing)(request())).toEqual({
            type: 'error',
            message: 'no wasm',
        });
        const run = createRunner(deps);
        expect(await run(level('m1'))).toEqual({
            type: 'error',
            message: 'the map builder is not open',
        });
        const wrong = await run({ pluginCode: 1 });
        expect(wrong.type).toBe('error');
        const stranger = await run({ type: 'level' });
        expect(stranger.type).toBe('error');
        const noName = await run(request({ inputs: [{ name: '', bytes: new ArrayBuffer(1) }] }));
        expect(noName.type).toBe('error');
        const shared = await run(
            request({ inputs: [{ name: 'a', bytes: new SharedArrayBuffer(1) }] }),
        );
        expect(shared.type).toBe('error');
        const broken = await run(request({ pluginCode: 'throw new Error("does not run")' }));
        expect(broken).toMatchObject({
            type: 'error',
            message: expect.stringContaining('does not run'),
        });
        const open = createRunner(deps);
        await open(request());
        expect(await open(request())).toEqual({
            type: 'error',
            message: 'the map builder is already open',
        });
    });
});
