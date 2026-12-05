import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadRegistryData, parseAssetsManifest, type LocalAssets } from './registryData.js';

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
        expect(assets?.extraction).toBe('built');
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

/* Review fix: a failed fetch of the local assets told the player no maps were built */
describe('loadRegistryData: whether an extraction has run', () => {
    afterEach(() => vi.unstubAllGlobals());

    const extractionWhen = async (assets: () => Promise<Response>) => {
        vi.stubGlobal('fetch', (url: string) =>
            url.endsWith('/assets-manifest.json')
                ? assets()
                : Promise.resolve(new Response(null, { status: 404 })),
        );
        let local: LocalAssets | null = null;
        await loadRegistryData('/registry', 'g', {
            isCancelled: () => false,
            setManifest: () => {},
            setHintGraph: () => {},
            setLocalAssets: a => (local = a),
        });
        return (local as LocalAssets | null)?.extraction;
    };

    it.each([
        [
            'none extracted (404)',
            () => Promise.resolve(new Response(null, { status: 404 })),
            'not-built',
        ],
        ['a server error', () => Promise.resolve(new Response(null, { status: 500 })), 'unknown'],
        ['no answer', () => Promise.reject(new TypeError('offline')), 'unknown'],
        ['a manifest', () => Promise.resolve(new Response('{}', { status: 200 })), 'built'],
    ] as const)('%s', async (_case, assets, expected) => {
        expect(await extractionWhen(assets)).toBe(expected);
    });
});
