import { describe, expect, it } from 'vitest';
import { emptyLocalAssets, parseAssetsManifest } from './registryData.js';

describe('parseAssetsManifest', () => {
    it('reads the extracted asset names and turns the ETag into a cache-busting rev', () => {
        const assets = parseAssetsManifest(
            { icons: ['bow'], maps: ['temple_f1'], sources: ['mods/hd.o2r'] },
            'W/"abc-123"',
        );
        expect(assets?.icons.has('bow')).toBe(true);
        expect(assets?.maps.has('temple_f1')).toBe(true);
        expect(assets?.actors.size).toBe(0);
        expect(assets?.sources).toEqual(['mods/hd.o2r']);
        expect(assets?.rev).toBe('Wabc123');
        expect(assets?.imageExt).toBe('webp');
        expect(assets?.built).toBe(true);
        expect(emptyLocalAssets().built).toBe(false);
        expect(
            parseAssetsManifest({ meshes: ['doom.e1m1'], imageExt: 'png' }, null)?.imageExt,
        ).toBe('png');
    });

    it('treats a malformed list as empty, and a non-object file as nothing to load', () => {
        expect(parseAssetsManifest({ icons: 'bow' }, null)?.icons.size).toBe(0);
        expect(parseAssetsManifest(null, null)).toBeNull();
        expect(parseAssetsManifest('oops', null)).toBeNull();
    });
});
