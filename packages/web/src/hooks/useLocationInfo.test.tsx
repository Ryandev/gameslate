import type { GameManifest, GameState } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pin, state as fixtureState } from '../testing/fixtures.js';
import { renderHook } from '../testing/renderHook.js';
import { useLocationInfo } from './useLocationInfo.js';

const state: GameState = {
    phase: 'menu',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'menus',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

describe('useLocationInfo title', () => {
    /* a game whose registry entry hasn't loaded, or doesn't exist, is still named by its pack */
    it('names the game by its pack when there is no manifest', () => {
        const hook = renderHook(() => useLocationInfo(null, state, 'Doom 64'));
        expect(hook.result.current.locationTitle).toBe('Doom 64');
        hook.unmount();
    });

    it("prefers the registry's title to the pack's", () => {
        const manifest = { title: 'Doom 64 (registry)', locations: {} };
        const hook = renderHook(() => useLocationInfo(manifest as never, state, 'Doom 64'));
        expect(hook.result.current.locationTitle).toBe('Doom 64 (registry)');
        hook.unmount();
    });

    it('says GameSlate with neither', () => {
        const hook = renderHook(() => useLocationInfo(null, state));
        expect(hook.result.current.locationTitle).toBe('GameSlate');
        hook.unmount();
    });
});

describe('useLocationInfo levels', () => {
    const [layer] = oneLayerMap([]).layers;
    const manifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'game',
        requiresStateSchema: 2,
        title: 'Game',
        capabilities: [],
        locations: {
            cellar: {
                name: 'Wine Cellar',
                levels: ['Lea Monde', 'Wine Cellar'],
                map: {
                    viewBox: [100, 100],
                    hysteresisMs: 0,
                    layers: layer
                        ? [{ ...layer, levels: ['Lea Monde', 'Wine Cellar', 'Gallows'] }]
                        : [],
                },
            },
        },
        items: {},
    };

    it('MAP-39: out of context the place is named by the whole list down to the floor', () => {
        const here = fixtureState({ locationId: 'cellar' });
        const hook = renderHook(() => useLocationInfo(manifest, here));
        expect(hook.result.current.locationTitle).toBe('Lea Monde › Wine Cellar › Gallows');
        /* the map's caption keeps the place's own name: the buttons sit under it */
        expect(hook.result.current.placeTitle).toBe('Wine Cellar');
        hook.unmount();
    });

    it("MAP-39: a pin's place is the floor that holds it, not the one the player is on", () => {
        const [floor] = oneLayerMap([]).layers;
        if (!floor) throw new Error('no floor');
        const two: GameManifest = {
            ...manifest,
            locations: {
                cellar: {
                    name: 'Wine Cellar',
                    levels: ['Lea Monde', 'Wine Cellar'],
                    map: {
                        viewBox: [100, 100],
                        hysteresisMs: 0,
                        layers: [
                            { ...floor, levels: ['Lea Monde', 'Wine Cellar', 'Gallows'] },
                            {
                                ...floor,
                                id: 'f2',
                                landmarks: [...floor.landmarks, pin('chest')],
                                levels: ['Lea Monde', 'Wine Cellar', 'Vault'],
                            },
                        ],
                    },
                },
            },
        };
        const hook = renderHook(() => useLocationInfo(two, fixtureState({ locationId: 'cellar' })));
        expect(hook.result.current.pinPlaceTitle(pin('chest'))).toBe(
            'Lea Monde › Wine Cellar › Vault',
        );
        hook.unmount();
    });

    it('MAP-40: a place with no levels is named as it always was', () => {
        const plain: GameManifest = {
            ...manifest,
            locations: { cellar: { name: 'Wine Cellar' } },
        };
        const hook = renderHook(() =>
            useLocationInfo(plain, fixtureState({ locationId: 'cellar' })),
        );
        expect(hook.result.current.locationTitle).toBe('Wine Cellar');
        hook.unmount();
    });
});

describe('useLocationInfo pinnable objectives', () => {
    /* Regression: a kind-less ref_ pin counted, though the map never draws calibration pins */
    it('counts an objective pin the map draws, not a ref_ calibration pin', () => {
        const manifest: GameManifest = {
            schemaVersion: 1,
            gameId: 'game',
            requiresStateSchema: 2,
            title: 'Game',
            capabilities: [],
            locations: {
                temple: {
                    name: 'Temple',
                    map: oneLayerMap([
                        pin('door', { requiresObjective: 'open_door' }),
                        pin('ref_bell', { requiresObjective: 'ring_bell' }),
                    ]),
                },
            },
            items: {},
        };
        const hook = renderHook(() => useLocationInfo(manifest, fixtureState()));
        expect([...hook.result.current.pinnableObjectiveIds]).toEqual(['open_door']);
    });
});
