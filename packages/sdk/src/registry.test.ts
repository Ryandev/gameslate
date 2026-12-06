import { describe, expect, it } from 'vitest';
import type { GameManifest, LocalManifest } from './registry.js';
import { getObjectiveStatus } from './logic.js';
import {
    effectiveLandmarkKind,
    GameManifestSchema,
    mergeLocalManifest,
    mergeLocalOrRegistry,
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
        schemaVersion: 1,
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

/* A map extracted before the registry named what completes an objective has the objective
 * without the rule; the merge must not drop the registry's rule with it. */
describe('mergeLocalManifest and completion rules', () => {
    const withRule: GameManifest = {
        ...manifest,
        locations: {
            e1m1: {
                name: 'Hangar',
                objectives: [{ id: 'key', label: 'Find the key', completedByItems: ['red_key'] }],
            },
        },
    };
    const stale: LocalManifest = {
        schemaVersion: 1,
        locations: { e1m1: { name: 'E1M1', objectives: [{ id: 'key', label: 'Key' }] } },
    };
    const state: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'e1m1',
        position: null,
        inventory: ['red_key'],
        objectives: {},
        flags: {},
    };

    it("keeps the registry's rule for a local objective that names none", () => {
        const [obj] = mergeLocalManifest(withRule, stale, '/l/').locations.e1m1?.objectives ?? [];
        expect(obj?.label).toBe('Key');
        expect(obj && getObjectiveStatus(obj, state, false)).toBe('complete');
    });

    it("keeps a local objective's own rule", () => {
        const own: LocalManifest = {
            schemaVersion: 1,
            locations: {
                e1m1: {
                    name: 'E1M1',
                    objectives: [{ id: 'key', label: 'Key', completedByFlags: ['door'] }],
                },
            },
        };
        const [obj] = mergeLocalManifest(withRule, own, '/l/').locations.e1m1?.objectives ?? [];
        expect(obj?.completedByItems).toBeUndefined();
        expect(obj?.completedByFlags).toEqual(['door']);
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

    it('a local map that disagrees with the registry is set aside, with the problem', () => {
        const registry: GameManifest = { ...manifest, locations: { cave: locations.cave } };
        const local: LocalManifest = { schemaVersion: 1, locations: { hill: locations.hill } };
        const { manifest: used, problems } = mergeLocalOrRegistry(registry, local, '/l/');
        expect(used).toBe(registry);
        expect(problems).toEqual(['objective "light" at hill is completed differently elsewhere']);
    });

    it('a local map that agrees is merged', () => {
        const registry: GameManifest = { ...manifest, locations: { cave: locations.cave } };
        const local: LocalManifest = { schemaVersion: 1, locations: { hill: { name: 'Hill' } } };
        const { manifest: used, problems } = mergeLocalOrRegistry(registry, local, '/l/');
        expect(problems).toEqual([]);
        expect(Object.keys(used.locations)).toEqual(['cave', 'hill']);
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
