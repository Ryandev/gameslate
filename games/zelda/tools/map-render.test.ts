import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InputFile } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { zeldaExtractor } from './assets.js';

/*
 * A map layer against the Python renderer's. layer-test.zip is a synthetic scene (no game data):
 * a room naming a textured floor drawn with vertex colours (lighting off) and a translucent water
 * triangle, with walkable collision under it; layer-test-registry.json places it; layer-test.json
 * is what render_layer_task drew (sha256 of the map and atlas RGBA, and of the mesh). On the real
 * OoT archive with the Reloaded HD pack all 119 layers matched: renders, atlases and meshes.
 */

const fixtures = path.join(__dirname, '../fixtures');
const file = (name: string, from: string): InputFile => {
    const bytes = fs.readFileSync(path.join(fixtures, from));
    return { name, size: bytes.length, read: (o, n) => new Uint8Array(bytes.subarray(o, o + n)) };
};
const expected = JSON.parse(fs.readFileSync(path.join(fixtures, 'layer-test.json'), 'utf8')) as {
    map: string;
    atlas: string;
    mesh: string;
    mapSize: [number, number];
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('map layers', () => {
    const inputs = [
        file('oot.o2r', 'layer-test.zip'),
        file('registry/manifest.json', 'layer-test-registry.json'),
    ];

    it("offers the registry's layers, and draws one exactly as the Python renderer does", () => {
        const ex = zeldaExtractor('oot');
        expect(ex.listAssets(inputs, 'folder').assets.map(a => a.id)).toContain(
            'layer.deku_tree-main',
        );
        const outputs = ex.buildAsset('layer.deku_tree-main', inputs);
        const map = outputs.find(o => o.kind === 'image' && o.purpose === 'map');
        const atlas = outputs.find(o => o.kind === 'image' && o.purpose === 'atlas');
        const mesh = outputs.find(o => o.kind === 'mesh');
        if (map?.kind !== 'image' || atlas?.kind !== 'image' || mesh?.kind !== 'mesh') {
            throw new Error('a layer builds a map, an atlas and a mesh');
        }
        expect([map.height, map.width]).toEqual(expected.mapSize);
        expect(sha(map.pixels)).toBe(expected.map);
        expect(sha(atlas.pixels)).toBe(expected.atlas);
        expect(sha(mesh.data)).toBe(expected.mesh);
    });

    it('says why there are no maps without registry data', () => {
        const list = zeldaExtractor('oot').listAssets(
            [file('oot.o2r', 'layer-test.zip')],
            'folder',
        );
        expect(list.assets.some(a => a.id.startsWith('layer.'))).toBe(false);
        expect(list.notes.join(' ')).toMatch(/registry/);
    });
});
