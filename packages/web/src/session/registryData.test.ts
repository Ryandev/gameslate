import type { GameManifest } from '@gameslate/sdk';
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

describe('loadRegistryData: the registry with the local maps over it', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const registry = {
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 1,
        title: 'G',
        capabilities: [],
        locations: {
            cave: {
                name: 'Cave',
                objectives: [{ id: 'light', label: 'Light it', completedByItems: ['lamp'] }],
            },
        },
        items: {},
    };
    const manifestWith = async (local: unknown) => {
        vi.stubGlobal('fetch', (url: string) => {
            if (url === '/registry/games/g/manifest.json')
                return Promise.resolve(new Response(JSON.stringify(registry)));
            if (url === '/local-assets/g/manifest.json')
                return Promise.resolve(new Response(JSON.stringify(local)));
            return Promise.resolve(new Response(null, { status: 404 }));
        });
        let manifest: GameManifest | null = null;
        await loadRegistryData('/registry', 'g', {
            isCancelled: () => false,
            setManifest: m => (manifest = m),
            setHintGraph: () => {},
            setLocalAssets: () => {},
        });
        return manifest as GameManifest | null;
    };

    /* a map extracted before the registry named the objective's items */
    it("keeps the registry's rule under a stale extracted map", async () => {
        const m = await manifestWith({
            schemaVersion: 1,
            locations: { cave: { name: 'Cave', objectives: [{ id: 'light', label: 'Light' }] } },
        });
        expect(m?.locations.cave?.objectives).toEqual([
            { id: 'light', label: 'Light', completedByItems: ['lamp'] },
        ]);
    });

    it('reports local maps that complete an objective differently, and keeps the registry', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const m = await manifestWith({
            schemaVersion: 1,
            locations: {
                hill: {
                    name: 'Hill',
                    objectives: [{ id: 'light', label: 'Light', completedByItems: ['torch'] }],
                },
            },
        });
        expect(Object.keys(m?.locations ?? {})).toEqual(['cave']);
        expect(error).toHaveBeenCalledWith(
            'local-assets manifest.json disagrees with the registry',
            ['objective "light" at hill is completed differently elsewhere'],
        );
    });
});
