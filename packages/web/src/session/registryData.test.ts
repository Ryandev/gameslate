import type { GameManifest } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAPS_BUILDER_UNLOADED } from '../map/mapsCode.js';
import {
    loadRegistryData,
    MAPS_UNLOADED,
    MAPS_OLDER,
    MAPS_UNREADABLE,
    parseAssetsManifest,
    type LocalAssets,
} from './registryData.js';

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
            setMapsProblem: () => {},
            setMapsBuild: () => {},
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
    /* local: the extracted manifest (a string: the body as served), or how fetching it goes */
    const load = async (local: unknown) => {
        vi.stubGlobal('fetch', (url: string) => {
            if (url === '/registry/games/g/manifest.json')
                return Promise.resolve(new Response(JSON.stringify(registry)));
            if (url !== '/local-assets/g/manifest.json' || local === undefined)
                return Promise.resolve(new Response(null, { status: 404 }));
            if (local instanceof Error) return Promise.reject(local);
            if (local instanceof Response) return Promise.resolve(local);
            const body = typeof local === 'string' ? local : JSON.stringify(local);
            return Promise.resolve(new Response(body));
        });
        let manifest: GameManifest | null = null;
        let problem: string | null | undefined;
        await loadRegistryData('/registry', 'g', {
            isCancelled: () => false,
            setManifest: m => (manifest = m),
            setHintGraph: () => {},
            setLocalAssets: () => {},
            setMapsProblem: p => (problem = p),
            setMapsBuild: () => {},
        });
        return { manifest: manifest as GameManifest | null, problem };
    };

    /* Regression: an extracted manifest that failed its schema, or a failed fetch of it, left the
     * game silently mapless */
    it.each<[string, unknown, string]>([
        ['failing its schema', { schemaVersion: 3 }, MAPS_UNREADABLE],
        /* contract 4: parsing would drop them, and the pins would read unopened */
        [
            'whose pins carry retired fields',
            {
                schemaVersion: 1,
                locations: {
                    cave: {
                        name: 'Cave',
                        map: { layers: [{ landmarks: [{ id: 'c', chestFlag: 3 }] }] },
                    },
                },
            },
            MAPS_OLDER,
        ],
        ['not JSON', '{"schemaVersion": 1, "loc', MAPS_UNREADABLE],
        ['a server error', new Response(null, { status: 500 }), MAPS_UNLOADED],
        ['no answer', new TypeError('offline'), MAPS_UNLOADED],
    ])(
        'an extracted manifest %s: the registry, and the player hears why',
        async (_n, local, said) => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const { manifest, problem } = await load(local);
            expect(Object.keys(manifest?.locations ?? {})).toEqual(['cave']);
            expect(problem).toBe(said);
        },
    );

    /* contract 4 changed nothing else a built manifest says: maps built before it still show */
    it('a manifest built before contract 4 whose pins carry no retired field: read as it is', async () => {
        const pin = (id: string) => ({ id, label: id, world: [0, 0, 0] });
        const layer = {
            id: 'f',
            name: 'F',
            priority: 0,
            rooms: [],
            svg: 'hill.svg',
            affine: [1, 0, 0, 1, 0, 0],
            headingOffsetDeg: 0,
            headingSign: 1,
            landmarks: [pin('a'), pin('b'), pin('c')],
        };
        const { manifest, problem } = await load({
            schemaVersion: 1,
            locations: { hill: { name: 'Hill', map: { viewBox: [1, 1], layers: [layer] } } },
        });
        expect(Object.keys(manifest?.locations ?? {})).toEqual(['cave', 'hill']);
        expect(problem).toBeNull();
    });

    it('nothing extracted: the registry, and no problem', async () => {
        const { manifest, problem } = await load(undefined);
        expect(Object.keys(manifest?.locations ?? {})).toEqual(['cave']);
        expect(problem).toBeNull();
    });

    /* a map extracted before the registry named the objective's items, or by an older plugin */
    it.each([
        ['names no rule', { id: 'light', label: 'Light' }],
        ['names an older rule', { id: 'light', label: 'Light', completedByItems: ['torch'] }],
    ])(
        "a local objective that %s takes the registry's, and the player hears to rebuild",
        async (_n, obj) => {
            const { manifest, problem } = await load({
                schemaVersion: 1,
                locations: { hill: { name: 'Hill', objectives: [obj] } },
            });
            expect(manifest?.locations.hill?.objectives).toEqual([
                { id: 'light', label: 'Light', completedByItems: ['lamp'] },
            ]);
            expect(problem).toMatch(/built by an older plugin: rebuild/);
        },
    );

    it('local-only objectives that disagree: the registry alone, reported', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const torch = { id: 'torch', label: 'Torch', completedByItems: ['a'] };
        const { manifest, problem } = await load({
            schemaVersion: 1,
            locations: {
                hill: { name: 'Hill', objectives: [torch] },
                peak: { name: 'Peak', objectives: [{ ...torch, completedByItems: ['b'] }] },
            },
        });
        expect(Object.keys(manifest?.locations ?? {})).toEqual(['cave']);
        expect(problem).toMatch(/don't agree with themselves/);
        expect(error).toHaveBeenCalledWith('local-assets manifest.json disagrees with itself', [
            'objective "torch" at peak is completed differently elsewhere',
        ]);
    });
});

describe('loadRegistryData: which asset code built the maps', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const plugin = { pluginId: 'plugin-a', name: 'Plugin A', version: '0.7.0' };
    const answer = (code: unknown) =>
        new Response(
            JSON.stringify({
                plugin,
                maps: { state: 'built', at: '2026-12-06T14:02:00.000Z', code },
            }),
        );
    let olderBy: string | null | undefined;
    let olderVersion: string | null | undefined;
    const notice = async (built: () => Promise<Response>, cancelled = false) => {
        const asked: string[] = [];
        vi.stubGlobal('fetch', (url: string) => {
            asked.push(url);
            return url === '/api/maps-built/g'
                ? built()
                : Promise.resolve(new Response(null, { status: 404 }));
        });
        let said: string | null | undefined;
        olderBy = undefined;
        olderVersion = undefined;
        await loadRegistryData('/registry', 'g', {
            isCancelled: () => cancelled,
            setManifest: () => {},
            setHintGraph: () => {},
            setLocalAssets: () => {},
            setMapsProblem: () => {},
            setMapsBuild: (n, p, v) => {
                said = n;
                olderBy = p;
                olderVersion = v;
            },
        });
        expect(asked).toContain('/api/maps-built/g');
        return said;
    };

    it.each<[string, () => Promise<Response>, string | null]>([
        [
            'other code built them',
            () =>
                Promise.resolve(
                    answer({ state: 'older', builtWith: { ...plugin, version: '0.5.11' } }),
                ),
            "This game's maps were built with Plugin A 0.5.11, not the installed 0.7.0: rebuild them in the cog (⚙) to update them.",
        ],
        ['current', () => Promise.resolve(answer({ state: 'current' })), null],
        /* the PC's answer that no loaded plugin provides the game */
        ['no plugin (404)', () => Promise.resolve(new Response(null, { status: 404 })), null],
        [
            'a server error',
            () => Promise.resolve(new Response(null, { status: 500 })),
            MAPS_BUILDER_UNLOADED,
        ],
        ['no answer', () => Promise.reject(new TypeError('offline')), MAPS_BUILDER_UNLOADED],
        [
            'an answer failing its schema',
            () => Promise.resolve(answer({ state: 'new' })),
            MAPS_BUILDER_UNLOADED,
        ],
    ])('MAP-17: %s', async (_, built, said) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(await notice(built)).toBe(said);
    });

    it('MAP-101: older maps hand the plugin to rebuild with to the model; every other answer hands none', async () => {
        await notice(() => Promise.resolve(answer({ state: 'older', builtWith: null })));
        expect(olderBy).toBe('plugin-a');
        expect(olderVersion).toBe('0.7.0');
        await notice(() => Promise.resolve(answer({ state: 'current' })));
        expect(olderBy).toBeNull();
        expect(olderVersion).toBeNull();
        await notice(() => Promise.resolve(new Response(null, { status: 500 })));
        expect(olderBy).toBeNull();
        expect(olderVersion).toBeNull();
    });

    it('MAP-17: a load the player has left says nothing', async () => {
        const older = answer({ state: 'older', builtWith: null });
        expect(await notice(() => Promise.resolve(older), true)).toBeUndefined();
    });
});
