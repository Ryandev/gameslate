import { describe, expect, it } from 'vitest';
import type { GameManifest, LocalManifest, ObjectiveMeta } from './registry.js';
import { getObjectiveStatus } from './logic.js';
import {
    effectiveLandmarkKind,
    GameManifestSchema,
    isOlderLocalManifest,
    LocalManifestSchema,
    mergeLocalAssets,
    mergeLocalManifest,
    resolveLayerSvgUrl,
} from './registry.js';
import type { GameState } from './types.js';

const layer = {
    id: 'e1m1',
    name: 'E1M1',
    priority: 1,
    rooms: [],
    svg: 'maps/e1m1.svg',
    affine: [1, 0, 0, 0, -1, 0] as [number, number, number, number, number, number],
    headingOffsetDeg: 90,
    headingSign: -1 as const,
    landmarks: [1, 2, 3].map(i => ({
        id: `c${i}`,
        label: 'Corner',
        world: [i, 0, i] as [number, number, number],
    })),
};

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations: { e1m1: { name: 'Hangar', act: 'Episode 1' }, e1m2: { name: 'Plant' } },
    items: {},
};

describe('mergeLocalManifest', () => {
    const local: LocalManifest = {
        schemaVersion: 2,
        locations: {
            e1m1: {
                name: 'E1M1',
                map: { viewBox: [1000, 800], hysteresisMs: 500, layers: [layer] },
            },
        },
    };
    const merged = mergeLocalManifest(manifest, local, '/local-assets/g/');

    it('adds the local map and points its svg at local assets', () => {
        expect(merged.locations.e1m1?.map?.layers[0]?.svg).toBe('/local-assets/g/maps/e1m1.svg');
        expect(merged.locations.e1m1?.act).toBe('Episode 1');
    });

    it('leaves registry-only locations alone', () => {
        expect(merged.locations.e1m2).toEqual({ name: 'Plant' });
    });
});

/* A plugin update changes the registry before the player rebuilds their maps, so a local map
 * may name an objective without its rule, or with an older one: the registry's applies. */
describe('mergeLocalAssets and completion rules', () => {
    const withRule: GameManifest = {
        ...manifest,
        locations: {
            e1m1: {
                name: 'Hangar',
                objectives: [{ id: 'key', label: 'Find the key', completedByItems: ['red_key'] }],
            },
        },
    };
    const localWith = (...objectives: ObjectiveMeta[]): LocalManifest => ({
        schemaVersion: 2,
        locations: {
            e1m1: {
                name: 'E1M1',
                map: { viewBox: [1000, 800], hysteresisMs: 500, layers: [layer] },
                objectives,
            },
        },
    });
    const state: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'e1m1',
        position: null,
        inventory: ['red_key'],
        objectives: {},
        flags: {},
    };
    const merge = (local: LocalManifest) => mergeLocalAssets(withRule, local, '/l/');
    const objectiveOf = (local: LocalManifest) =>
        merge(local).manifest.locations.e1m1?.objectives?.[0];

    it.each<[string, ObjectiveMeta]>([
        ['names none', { id: 'key', label: 'Key' }],
        ['names an empty list', { id: 'key', label: 'Key', completedByItems: [] }],
        ['names an older one', { id: 'key', label: 'Key', completedByFlags: ['door'] }],
    ])("the registry's rule replaces a local objective's that %s", (_name, obj) => {
        const merged = objectiveOf(localWith(obj));
        expect(merged).toEqual({ id: 'key', label: 'Key', completedByItems: ['red_key'] });
        expect(merged && getObjectiveStatus(merged, state, false)).toBe('complete');
        /* the local map stays */
        expect(merge(localWith(obj)).manifest.locations.e1m1?.map?.layers[0]?.svg).toBe(
            '/l/maps/e1m1.svg',
        );
    });

    it('reports a local rule that differed as stale, once per objective', () => {
        const old = { id: 'key', label: 'Key', completedByFlags: ['door'] };
        const local: LocalManifest = {
            schemaVersion: 2,
            locations: {
                e1m1: { name: 'E1M1', objectives: [old] },
                e1m2: { name: 'E1M2', objectives: [old] },
            },
        };
        expect(merge(local).staleObjectives).toEqual(['key']);
        expect(
            merge(localWith({ ...old, completedByItems: ['red_key'], completedByFlags: [] }))
                .staleObjectives,
        ).toEqual([]);
    });

    it("a registry objective with no rule drops a local one's", () => {
        const noRule: GameManifest = {
            ...manifest,
            locations: { e1m1: { name: 'Hangar', objectives: [{ id: 'key', label: 'Key' }] } },
        };
        const local = localWith({ id: 'key', label: 'Key', completedByItems: ['red_key'] });
        const { manifest: m, staleObjectives } = mergeLocalAssets(noRule, local, '/l/');
        expect(m.locations.e1m1?.objectives).toEqual([{ id: 'key', label: 'Key' }]);
        expect(staleObjectives).toEqual(['key']);
    });

    it('a registry objective with an empty list has no rule either', () => {
        const empty: GameManifest = {
            ...manifest,
            locations: {
                e1m1: {
                    name: 'Hangar',
                    objectives: [{ id: 'key', label: 'Key', completedByItems: [] }],
                },
            },
        };
        const local = localWith({ id: 'key', label: 'Key', completedByFlags: ['door'] });
        expect(mergeLocalAssets(empty, local, '/l/').manifest.locations.e1m1?.objectives).toEqual([
            { id: 'key', label: 'Key' },
        ]);
    });

    it('mergeLocalManifest gives the same manifest', () => {
        const local = localWith({ id: 'key', label: 'Key' });
        expect(mergeLocalManifest(withRule, local, '/l/')).toEqual(merge(local).manifest);
    });
});

describe('objectives shared between locations', () => {
    const lamp = { id: 'light', label: 'Light it', completedByItems: ['lamp'] };
    const locations = {
        cave: { name: 'Cave', objectives: [lamp] },
        hill: { name: 'Hill', objectives: [{ ...lamp, completedByItems: ['torch'] }] },
    };

    it('the manifest schema refuses ones completed differently', () => {
        const result = GameManifestSchema.safeParse({ ...manifest, locations });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.message).toMatch(
            /objective "light" at hill is completed differently elsewhere/,
        );
    });

    it('the manifest schema takes ones that agree', () => {
        const agree = { ...locations, hill: { name: 'Hill', objectives: [lamp] } };
        expect(GameManifestSchema.safeParse({ ...manifest, locations: agree }).success).toBe(true);
    });

    it('a local map at odds with a registry objective takes its rule and stays', () => {
        const registry: GameManifest = { ...manifest, locations: { cave: locations.cave } };
        const local: LocalManifest = { schemaVersion: 2, locations: { hill: locations.hill } };
        const merged = mergeLocalAssets(registry, local, '/l/');
        expect(merged.conflicts).toEqual([]);
        expect(merged.staleObjectives).toEqual(['light']);
        expect(merged.manifest.locations.hill?.objectives).toEqual([lamp]);
    });

    it('local maps whose own objectives disagree are left out, with the problem', () => {
        const registry: GameManifest = { ...manifest, locations: {} };
        const local: LocalManifest = { schemaVersion: 2, locations };
        const merged = mergeLocalAssets(registry, local, '/l/');
        expect(merged.manifest).toBe(registry);
        expect(merged.conflicts).toEqual([
            'objective "light" at hill is completed differently elsewhere',
        ]);
    });

    it('a local map that agrees is merged', () => {
        const registry: GameManifest = { ...manifest, locations: { cave: locations.cave } };
        const local: LocalManifest = { schemaVersion: 2, locations: { hill: { name: 'Hill' } } };
        const merged = mergeLocalAssets(registry, local, '/l/');
        expect(merged.conflicts).toEqual([]);
        expect(Object.keys(merged.manifest.locations)).toEqual(['cave', 'hill']);
    });
});

describe('local manifest versions (contract 4)', () => {
    it('tells a manifest written before contract 4 from a current or broken one', () => {
        expect(isOlderLocalManifest({ schemaVersion: 1, locations: {} })).toBe(true);
        expect(isOlderLocalManifest({ schemaVersion: 2, locations: {} })).toBe(false);
        expect(isOlderLocalManifest(null)).toBe(false);
        expect(LocalManifestSchema.safeParse({ schemaVersion: 1, locations: {} }).success).toBe(
            false,
        );
    });
});

describe('resolveLayerSvgUrl', () => {
    it.each([
        ['games/pd/maps/a.svg', '/registry/games/pd/maps/a.svg'],
        ['/local-assets/g/maps/e1m1.svg', '/local-assets/g/maps/e1m1.svg'],
        ['https://x/y.svg', 'https://x/y.svg'],
    ])('%s', (svg, url) => expect(resolveLayerSvgUrl('/registry/', svg)).toBe(url));
});

describe('effectiveLandmarkKind', () => {
    it.each([
        ['an explicit kind, over the ref_ prefix', { id: 'ref_a', kind: 'npc' as const }, 'npc'],
        ['a ref_ id, over an objective', { id: 'ref_a', requiresObjective: 'o' }, 'calibration'],
        [
            'a pin waiting on an objective',
            { id: 'a', requiresObjective: 'o', spoilerFree: true },
            'objective',
        ],
        ['a spoiler-free pin', { id: 'a', spoilerFree: true }, 'entry'],
        ['a plain pin', { id: 'a' }, 'poi'],
    ])('%s', (_name, pin, kind) => expect(effectiveLandmarkKind(pin)).toBe(kind));
});
