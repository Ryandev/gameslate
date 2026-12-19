import { describe, expect, it } from 'vitest';
import { joinLevels, levelAbove, levelProblems, levelsHere, levelsOf, ownLevel } from './levels.js';
import {
    GameManifestSchema,
    type GameManifest,
    type LocationMeta,
    type MapLayer,
} from './registry.js';

/* MAP-36: places and floors as ordered levels, broadest first; MAP-41: the contract check. */

const layer = (id: string, over: Partial<MapLayer> = {}): MapLayer => ({
    id,
    name: id,
    priority: id === 'cellar' ? 0 : 1,
    rooms: [],
    svg: `${id}.svg`,
    affine: [1, 0, 0, 0, -1, 0],
    headingOffsetDeg: 0,
    headingSign: 1 as const,
    landmarks: [1, 2, 3].map(i => ({
        id: `c${i}`,
        label: 'C',
        world: [i, 0, i] as [number, number, number],
    })),
    ...over,
});

const manifest = (locations: Record<string, LocationMeta>): GameManifest => ({
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations,
    items: {},
});

const place = (over: Partial<LocationMeta>): LocationMeta => ({
    name: 'Wine Cellar',
    map: { viewBox: [10, 10], hysteresisMs: 0, layers: [layer('cellar'), layer('gallows')] },
    ...over,
});

const parsePlace = (over: Partial<LocationMeta>) =>
    GameManifestSchema.safeParse(manifest({ cellar: place(over) }));

describe('levels in the registry', () => {
    it('MAP-36: a place and a floor may carry levels, and a pack giving none still parses', () => {
        const withLevels = GameManifestSchema.parse(
            manifest({
                cellar: place({
                    levels: ['Lea Monde', 'Wine Cellar'],
                    map: {
                        viewBox: [10, 10],
                        hysteresisMs: 0,
                        layers: [layer('g', { levels: ['Lea Monde', 'Wine Cellar', 'Gallows'] })],
                    },
                }),
            }),
        );
        expect(withLevels.locations.cellar?.levels).toEqual(['Lea Monde', 'Wine Cellar']);
        expect(withLevels.locations.cellar?.map?.layers[0]?.levels).toEqual([
            'Lea Monde',
            'Wine Cellar',
            'Gallows',
        ]);
        const none = GameManifestSchema.parse(manifest({ cellar: place({}) }));
        expect(none.locations.cellar?.levels).toBeUndefined();
    });

    it('MAP-36: an empty list or a blank level is refused', () => {
        expect(parsePlace({ levels: [] }).success).toBe(false);
        expect(parsePlace({ levels: ['Lea Monde', ''] }).success).toBe(false);
    });
});

describe('levelProblems', () => {
    const loc = (over: Partial<LocationMeta>): Record<string, LocationMeta> => ({
        cellar: { name: 'Wine Cellar', ...over },
    });

    it('MAP-41: a floor whose own level repeats its parent is a problem, in any case', () => {
        const problems = levelProblems({
            cellar: place({
                map: {
                    viewBox: [10, 10],
                    hysteresisMs: 0,
                    layers: [
                        layer('gallows', { levels: ['Lea Monde', 'Wine Cellar', 'wine cellar'] }),
                    ],
                },
            }),
        });
        expect(problems).toEqual([
            'place cellar, floor gallows: level "wine cellar" repeats the level above it',
        ]);
        expect(
            parsePlace({
                map: {
                    viewBox: [10, 10],
                    hysteresisMs: 0,
                    layers: [layer('g', { levels: ['A', 'A'] })],
                },
            }).success,
        ).toBe(false);
    });

    it('MAP-41: a place that repeats a level, and a floor that leaves its place, are problems', () => {
        expect(levelProblems(loc({ levels: ['Lea Monde', 'Lea Monde'] }))).toHaveLength(1);
        const stray = place({
            levels: ['Lea Monde', 'Wine Cellar'],
            map: {
                viewBox: [10, 10],
                hysteresisMs: 0,
                layers: [layer('g', { levels: ['Elsewhere', 'Gallows'] })],
            },
        });
        expect(levelProblems({ cellar: stray })).toEqual([
            "place cellar, floor g: levels don't start with the place's levels",
        ]);
    });

    it('MAP-41: well formed levels, and none at all, are no problem', () => {
        expect(levelProblems(loc({ levels: ['Lea Monde', 'Wine Cellar'] }))).toEqual([]);
        expect(levelProblems(loc({}))).toEqual([]);
        expect(levelProblems({ cellar: place({}) })).toEqual([]);
    });
});

describe('reading levels', () => {
    const floor = { levels: ['Lea Monde', 'Wine Cellar', 'Gallows'] };

    it('MAP-36: a floor reads its own level and the one above it', () => {
        expect(ownLevel(floor)).toBe('Gallows');
        expect(levelAbove(floor)).toBe('Wine Cellar');
        expect(levelAbove({ levels: ['Gallows'] })).toBeUndefined();
        expect(ownLevel({})).toBeUndefined();
        expect(levelAbove({})).toBeUndefined();
    });

    it('MAP-39: where the player is names the floor`s whole list, else the place`s, else its name', () => {
        const wine = { name: 'Wine Cellar', levels: ['Lea Monde', 'Wine Cellar'] };
        expect(joinLevels(levelsOf(wine, floor))).toBe('Lea Monde › Wine Cellar › Gallows');
        expect(joinLevels(levelsOf(wine, {}))).toBe('Lea Monde › Wine Cellar');
        expect(joinLevels(levelsOf({ name: 'Hangar' }))).toBe('Hangar');
    });

    it('MAP-39: the floor the position puts the player on gives the levels', () => {
        const m = manifest({
            cellar: place({
                levels: ['Lea Monde', 'Wine Cellar'],
                map: {
                    viewBox: [10, 10],
                    hysteresisMs: 0,
                    layers: [
                        layer('cellar', {
                            yRange: [-10, 0],
                            levels: ['Lea Monde', 'Wine Cellar', 'Vault'],
                        }),
                        layer('gallows', {
                            yRange: [1, 10],
                            levels: ['Lea Monde', 'Wine Cellar', 'Gallows'],
                        }),
                    ],
                },
            }),
        });
        const parsed: GameManifest = GameManifestSchema.parse(m);
        const cellar = parsed.locations.cellar;
        if (!cellar) throw new Error('no place');
        const at = (y: number) => joinLevels(levelsHere(cellar, { x: 0, y, z: 0, headingDeg: 0 }));
        expect(at(5)).toBe('Lea Monde › Wine Cellar › Gallows');
        expect(at(-5)).toBe('Lea Monde › Wine Cellar › Vault');
        expect(joinLevels(levelsHere(cellar, null))).toBe('Lea Monde › Wine Cellar');
    });
});
