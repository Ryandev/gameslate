import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AssetOutputWire } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { FsAssetStore, MemoryAssetStore, type AssetStore } from './store.js';
import { AssetWriter } from './writer.js';

const landmark = (id: string) => ({ id, label: id, world: [0, 0, 0] as [number, number, number] });
const outputs: AssetOutputWire[] = [
    {
        kind: 'floorplan',
        id: 'c.map01',
        drawing: {
            width: 10,
            height: 20,
            background: '#000000',
            layers: [{ fill: '#112233', fillRule: 'evenodd', paths: ['M0 0L1 1Z'] }],
        },
    },
    {
        kind: 'location',
        id: 'c.map01',
        location: {
            name: 'Map 1',
            map: {
                viewBox: [10, 20],
                hysteresisMs: 500,
                layers: [
                    {
                        id: 'c.map01',
                        name: 'Map 1',
                        priority: 1,
                        rooms: [],
                        svg: 'maps/c.map01.svg',
                        affine: [1, 0, 0, 0, 1, 0],
                        headingOffsetDeg: 0,
                        headingSign: 1,
                        landmarks: ['a', 'b', 'c'].map(landmark),
                    },
                ],
            },
        },
    },
    { kind: 'nav', id: 'c.map01', graph: { schemaVersion: 1, areas: [], links: [] } },
    { kind: 'notes', id: 'c.map01', json: '{"a":1}' },
];

/** every file a store holds, by path, as text (the files here are all text) */
function snapshot(store: AssetStore, folders: readonly string[]): Record<string, string> {
    const all: Record<string, string> = {};
    for (const f of ['manifest.json', 'assets-manifest.json']) {
        const text = store.readText(f);
        if (text !== undefined) all[f] = text;
    }
    for (const dir of folders) {
        for (const name of store.list(dir))
            all[`${dir}/${name}`] = store.readText(`${dir}/${name}`) ?? '';
    }
    return all;
}

const FOLDERS = ['maps', 'navs', 'notes', 'labels'];

function run(store: AssetStore | string): void {
    const w = new AssetWriter(store, 'game');
    w.write(outputs, []);
    w.finish({ complete: true });
}

describe('asset stores', () => {
    it('DEMO-07: a run written to memory holds exactly the files a run written to disk does', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-store-'));
        const memory = new MemoryAssetStore();
        run(dir);
        run(memory);
        const onDisk = snapshot(new FsAssetStore(dir), FOLDERS);
        expect(Object.keys(onDisk)).toContain('maps/c.map01.svg');
        expect(Object.keys(onDisk)).toContain('navs/c.map01.json');
        expect(snapshot(memory, FOLDERS)).toEqual(onDisk);
    });

    it('DEMO-07: a later complete run in memory drops the notes no asset builds, as on disk', () => {
        const memory = new MemoryAssetStore();
        run(memory);
        const w = new AssetWriter(memory, 'game');
        w.write(
            outputs.filter(o => o.kind !== 'notes'),
            [],
        );
        w.finish({ complete: true });
        expect(memory.list('notes')).toEqual([]);
        expect(memory.list('navs')).toEqual(['c.map01.json']);
    });

    it('DEMO-07: memory keeps a copy of what it is given, so a caller reusing its buffer changes nothing', () => {
        const memory = new MemoryAssetStore();
        const bytes = new Uint8Array([1, 2, 3]);
        memory.write('a.bin', bytes);
        bytes[0] = 9;
        expect(memory.entries().get('a.bin')).toEqual(new Uint8Array([1, 2, 3]));
    });

    it('DEMO-07: a link to a file that is not there is an error, not a quiet nothing', () => {
        expect(() => new MemoryAssetStore().link('a', 'b')).toThrow(/no file a/);
    });
});
