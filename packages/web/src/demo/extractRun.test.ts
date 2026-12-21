import { loadQuickJs } from '@gameslate/sdk/host';
import { describe, expect, it } from 'vitest';
import { runJob, type JobDeps } from './extractRun.js';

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

describe('the extraction the Worker runs', () => {
    it('DEMO-07: bytes in, the plugin run over them, text files as text and pictures as PNG bytes out; a failed asset is said', async () => {
        const reply = await runJob(request(), deps);
        if (reply.type !== 'done') throw new Error(`not done: ${JSON.stringify(reply)}`);
        expect(reply.notes).toEqual(['first byte 42 of in.wad']);
        expect(reply.built).toBe(1);
        expect(reply.failed).toEqual([{ id: 'bad', error: expect.stringContaining('malformed') }]);
        const files = new Map(reply.files);
        const nav = files.get('navs/a.json');
        expect(typeof nav).toBe('string');
        expect(JSON.parse(String(nav))).toMatchObject({ schemaVersion: 1 });
        const picture = [...files].find(([name]) => name.endsWith('.png'))?.[1];
        expect(picture).toBeInstanceOf(Uint8Array);
        expect([...(picture as Uint8Array).subarray(0, 8)]).toEqual([
            137, 80, 78, 71, 13, 10, 26, 10,
        ]);
    });

    it('DEMO-36: each asset through is reported, of the total listed', async () => {
        const seen: Array<[number, number]> = [];
        await runJob(request(), { ...deps, onProgress: (d, t) => seen.push([d, t]) });
        expect(seen).toEqual([
            [0, 2],
            [1, 2],
            [2, 2],
        ]);
    });

    it("MAP-51, MAP-52: the part of the player's place is built first, and each part's files are reported as it lands, the index among them", async () => {
        const place = (
            id: string,
        ) => `{ kind: 'location', id: '${id}', location: { name: '${id}', map: { viewBox: [1, 1], layers: [{
            id: 'floor', name: 'Floor', priority: 0, rooms: [], svg: 'maps/${id}.svg',
            affine: [1, 0, 0, 0, 1, 0], headingOffsetDeg: 0, headingSign: 1,
            landmarks: ['x', 'y', 'z'].map(p => ({ id: p, label: p, world: [0, 0, 0] })) }] } } }`;
        const pluginCode = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ['m1', 'm2'].map(id => ({ id, label: id, locations: [id] })), notes: [] }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'floorplan', id, drawing: { width: 1, height: 1, background: '#000000', layers: [] } },
        id === 'm1' ? ${place('m1')} : ${place('m2')},
    ]),
};`;
        const parts: string[][] = [];
        const reply = await runJob(request({ pluginCode, firstLocation: 'm2' }), {
            ...deps,
            onPart: files => parts.push(files.map(([name]) => name)),
        });
        expect(reply.type).toBe('done');
        expect(parts).toEqual([
            ['assets-manifest.json', 'manifest.json', 'maps/m2.svg'],
            ['assets-manifest.json', 'manifest.json', 'maps/m1.svg'],
        ]);
    });

    it('DEMO-07: a thrown error, a message of the wrong shape and a sandbox that will not load are error replies', async () => {
        const failing: JobDeps = { loadQuickJs: () => Promise.reject(new Error('no wasm')) };
        expect(await runJob(request(), failing)).toEqual({ type: 'error', message: 'no wasm' });
        const wrong = await runJob({ pluginCode: 1 }, deps);
        expect(wrong.type).toBe('error');
        const noName = await runJob(
            request({ inputs: [{ name: '', bytes: new ArrayBuffer(1) }] }),
            deps,
        );
        expect(noName.type).toBe('error');
        const shared = await runJob(
            request({ inputs: [{ name: 'a', bytes: new SharedArrayBuffer(1) }] }),
            deps,
        );
        expect(shared.type).toBe('error');
        const broken = await runJob(
            request({ pluginCode: 'throw new Error("does not run")' }),
            deps,
        );
        expect(broken).toMatchObject({
            type: 'error',
            message: expect.stringContaining('does not run'),
        });
    });
});
