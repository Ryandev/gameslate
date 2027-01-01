import { describe, expect, it } from 'vitest';
import type { GameManifest, LocalManifest, ObjectiveMeta } from './registry-schema.js';
import { getObjectiveStatus } from './logic.js';
import {
    effectiveLandmarkKind,
    mergeLocalAssets,
    mergeLocalManifest,
    resolveLayerSvgUrl,
} from './registry.js';
import {
    LandmarkSchema,
    GameManifestSchema,
    HintGraphSchema,
    usesRetiredPinFields,
    LocalManifestSchema,
} from './registry-schema.js';
import type { GameState } from './types-schema.js';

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

describe("MAP-508: local sharedLayers are merged into the game's", () => {
    const shared = (id: string, svg: string) => ({ ...layer, id, svg });
    it('adds them with their svg under the local folder, over a registry one of the same id', () => {
        const base: GameManifest = {
            ...manifest,
            sharedLayers: [shared('a', 'maps/a.svg'), shared('b', 'maps/b.svg')],
        };
        const local: LocalManifest = {
            schemaVersion: 1,
            locations: {},
            sharedLayers: [shared('b', 'maps/b-local.svg'), shared('c', '/maps/c.svg')],
        };
        const merged = mergeLocalAssets(base, local, '/l/').manifest.sharedLayers;
        expect(merged?.map(l => [l.id, l.svg])).toEqual([
            ['a', 'maps/a.svg'],
            ['b', '/l/maps/b-local.svg'],
            ['c', '/l/maps/c.svg'],
        ]);
    });
    it("leaves the game's alone when the player has none", () => {
        const base: GameManifest = { ...manifest, sharedLayers: [shared('a', 'maps/a.svg')] };
        const merged = mergeLocalAssets(base, { schemaVersion: 1, locations: {} }, '/l/');
        expect(merged.manifest.sharedLayers).toEqual(base.sharedLayers);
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
        schemaVersion: 1,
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
            schemaVersion: 1,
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

    it("MISSIONS-27: the registry's completedBy replaces a local one, and an older one is stale", () => {
        const by: GameManifest = {
            ...manifest,
            locations: {
                e1m1: {
                    name: 'Hangar',
                    objectives: [{ id: 'key', label: 'Key', completedBy: { flag: 'door' } }],
                },
            },
        };
        const local = localWith({ id: 'key', label: 'Key', completedBy: { flag: 'old' } });
        const merged = mergeLocalAssets(by, local, '/l/');
        expect(merged.manifest.locations.e1m1?.objectives?.[0]?.completedBy).toEqual({
            flag: 'door',
        });
        expect(merged.staleObjectives).toEqual(['key']);
        const none = mergeLocalAssets(by, localWith({ id: 'key', label: 'Key' }), '/l/');
        expect(none.manifest.locations.e1m1?.objectives?.[0]?.completedBy).toEqual({
            flag: 'door',
        });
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

    it('MISSIONS-27: the manifest schema refuses a shared id with different completedBy', () => {
        const withBy = (flag: string) => ({
            name: 'X',
            objectives: [{ id: 'k', label: 'K', completedBy: { flag } }],
        });
        const result = GameManifestSchema.safeParse({
            ...manifest,
            locations: { cave: withBy('a'), hill: withBy('b') },
        });
        expect(result.error?.issues[0]?.message).toMatch(
            /objective "k" at hill is completed differently elsewhere/,
        );
        expect(
            GameManifestSchema.safeParse({
                ...manifest,
                locations: { cave: withBy('a'), hill: withBy('a') },
            }).success,
        ).toBe(true);
    });

    it('MISSIONS-27: the manifest schema refuses a malformed completedBy', () => {
        const bad = {
            name: 'X',
            objectives: [{ id: 'k', label: 'K', completedBy: { flagg: 'a' } }],
        };
        expect(
            GameManifestSchema.safeParse({ ...manifest, locations: { cave: bad } }).success,
        ).toBe(false);
    });

    it('MISSIONS-28: an objective takes a detail, and refuses a blank one', () => {
        const withDetail = (detail: string) => ({
            name: 'X',
            objectives: [{ id: 'k', label: 'K', detail }],
        });
        const parsed = GameManifestSchema.safeParse({
            ...manifest,
            locations: { cave: withDetail('Behind the blue door.') },
        });
        expect(parsed.data?.locations.cave?.objectives?.[0]?.detail).toBe('Behind the blue door.');
        expect(
            GameManifestSchema.safeParse({ ...manifest, locations: { cave: withDetail('') } })
                .success,
        ).toBe(false);
    });

    it('the manifest schema takes ones that agree', () => {
        const agree = { ...locations, hill: { name: 'Hill', objectives: [lamp] } };
        expect(GameManifestSchema.safeParse({ ...manifest, locations: agree }).success).toBe(true);
    });

    it('a local map at odds with a registry objective takes its rule and stays', () => {
        const registry: GameManifest = { ...manifest, locations: { cave: locations.cave } };
        const local: LocalManifest = { schemaVersion: 1, locations: { hill: locations.hill } };
        const merged = mergeLocalAssets(registry, local, '/l/');
        expect(merged.conflicts).toEqual([]);
        expect(merged.staleObjectives).toEqual(['light']);
        expect(merged.manifest.locations.hill?.objectives).toEqual([lamp]);
    });

    it('local maps whose own objectives disagree are left out, with the problem', () => {
        const registry: GameManifest = { ...manifest, locations: {} };
        const local: LocalManifest = { schemaVersion: 1, locations };
        const merged = mergeLocalAssets(registry, local, '/l/');
        expect(merged.manifest).toBe(registry);
        expect(merged.conflicts).toEqual([
            'objective "light" at hill is completed differently elsewhere',
        ]);
    });

    it('a local map that agrees is merged', () => {
        const registry: GameManifest = { ...manifest, locations: { cave: locations.cave } };
        const local: LocalManifest = { schemaVersion: 1, locations: { hill: { name: 'Hill' } } };
        const merged = mergeLocalAssets(registry, local, '/l/');
        expect(merged.conflicts).toEqual([]);
        expect(Object.keys(merged.manifest.locations)).toEqual(['cave', 'hill']);
    });
});

describe('usesRetiredPinFields (contract 4)', () => {
    const layer = (pin: Record<string, unknown>) => ({
        id: 'f',
        name: 'F',
        priority: 0,
        rooms: [],
        svg: 'a.svg',
        affine: [1, 0, 0, 1, 0, 0],
        headingOffsetDeg: 0,
        headingSign: 1,
        landmarks: [
            pin,
            { id: 'b', label: 'B', world: [0, 0, 0] },
            { id: 'c', label: 'C', world: [0, 0, 0] },
        ],
    });
    const built = (pin: Record<string, unknown>) => ({
        schemaVersion: 1,
        locations: {
            town: { name: 'Town' },
            cave: { name: 'Cave', map: { viewBox: [1, 1], layers: [layer(pin)] } },
        },
    });
    const pin = { id: 'a', label: 'A', world: [0, 0, 0] };

    it.each<[string, unknown, boolean]>([
        ['a pin with chestFlag', built({ ...pin, chestFlag: 3 }), true],
        ['a pin with gsFlag', built({ ...pin, gsFlag: { index: 1, mask: 2 } }), true],
        ['pins without them', built({ ...pin, collectedBy: { flag: 'x' } }), false],
        ['no maps', { schemaVersion: 1, locations: { town: { name: 'Town' } } }, false],
        ['another shape', null, false],
    ])('%s', (_name, raw, retired) => {
        expect(usesRetiredPinFields(raw)).toBe(retired);
    });

    /* Regression: they were stripped like any unknown key, so a pin still written with one
     * parsed fine and was never tracked */
    it.each([
        ['chestFlag', { chestFlag: 3 }],
        ['gsFlag', { gsFlag: { index: 1, mask: 2 } }],
    ])('the pin schema refuses %s, saying why', (name, field) => {
        const parsed = LandmarkSchema.safeParse({ ...pin, ...field });
        expect(parsed.error?.issues.map(i => [i.path.join('.'), i.message])).toEqual([
            [name, expect.stringMatching(/retired in contract 4.*collectedBy/)],
        ]);
        expect(LocalManifestSchema.safeParse(built({ ...pin, ...field })).success).toBe(false);
    });

    it('reads a manifest without them as it is', () => {
        expect(
            LocalManifestSchema.parse(built(pin)).locations.cave?.map?.layers[0]?.landmarks,
        ).toHaveLength(3);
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

describe('a map layer’s explored cells', () => {
    const local = (exploredWhen: unknown) =>
        LocalManifestSchema.safeParse({
            schemaVersion: 1,
            locations: {
                e1m1: {
                    name: 'Hangar',
                    map: { viewBox: [10, 10], layers: [{ ...layer, exploredWhen }] },
                },
            },
        });

    it('MAP-19: takes a condition a cell, by the ids its drawing tags', () => {
        const cells = { r0_c1: { bit: { set: 'castleMap', index: 0, mask: 3 } } };
        const parsed = local(cells);
        expect(parsed.success && parsed.data.locations.e1m1?.map?.layers[0]?.exploredWhen).toEqual(
            cells,
        );
    });

    it('MAP-19: refuses a cell id a drawing could not carry', () => {
        expect(local({ 'a"b': { flag: 'x' } }).success).toBe(false);
    });
});

describe('a map layer’s secret cells', () => {
    const local = (secretWhen: unknown) =>
        LocalManifestSchema.safeParse({
            schemaVersion: 1,
            locations: {
                e1m1: {
                    name: 'Hangar',
                    map: { viewBox: [10, 10], layers: [{ ...layer, secretWhen }] },
                },
            },
        });

    it('MAP-173: takes a condition a cell, and refuses an id a drawing could not carry', () => {
        const cells = { r0_c1: { flag: 'wallBroken' } };
        const parsed = local(cells);
        expect(parsed.success && parsed.data.locations.e1m1?.map?.layers[0]?.secretWhen).toEqual(
            cells,
        );
        expect(local({ 'a"b': { flag: 'x' } }).success).toBe(false);
    });
});

describe('MAP-579: a map layer’s drawnWhen', () => {
    const local = (drawnWhen: unknown) =>
        LocalManifestSchema.safeParse({
            schemaVersion: 1,
            locations: {
                e1m1: {
                    name: 'Hangar',
                    map: { viewBox: [10, 10], layers: [{ ...layer, drawnWhen }] },
                },
            },
        });

    it('takes a condition a cell, and refuses an id a drawing could not carry', () => {
        const cells = { door_open: { flag: 'doorOpen' } };
        const parsed = local(cells);
        expect(parsed.success && parsed.data.locations.e1m1?.map?.layers[0]?.drawnWhen).toEqual(
            cells,
        );
        expect(local({ 'a"b': { flag: 'x' } }).success).toBe(false);
    });
});

describe('MAP-593: a map layer’s opensAs', () => {
    it('MAP-593: is Outline or left out', () => {
        const read = (opensAs: unknown) =>
            LocalManifestSchema.safeParse({
                schemaVersion: 1,
                locations: {
                    e1m1: {
                        name: 'Hangar',
                        map: { viewBox: [10, 10], layers: [{ ...layer, opensAs }] },
                    },
                },
            });
        const parsed = read('outline');
        expect(parsed.success && parsed.data.locations.e1m1?.map?.layers[0]?.opensAs).toBe(
            'outline',
        );
        expect(read(undefined).success).toBe(true);
        expect(read('render').success).toBe(false);
    });
});

describe('MAP-31: a map layer’s place names', () => {
    const local = (placeNames: unknown) =>
        LocalManifestSchema.safeParse({
            schemaVersion: 1,
            locations: {
                e1m1: {
                    name: 'Hangar',
                    map: { viewBox: [10, 10], layers: [{ ...layer, placeNames }] },
                },
            },
        });

    it('takes a name, where it is drawn and the area it waits for', () => {
        const names = [
            { label: 'Hangar', world: [1, 0, 1], area: 'e1m1' },
            { label: 'Courtyard', world: [4, 0, 4] },
        ];
        const parsed = local(names);
        expect(parsed.success && parsed.data.locations.e1m1?.map?.layers[0]?.placeNames).toEqual(
            names,
        );
    });

    it('refuses a name with no text, or an empty area', () => {
        expect(local([{ label: '', world: [1, 0, 1] }]).success).toBe(false);
        expect(local([{ label: 'Hangar', world: [1, 0, 1], area: '' }]).success).toBe(false);
    });
});

describe('CHAT-32, CHAT-33: a written hint', () => {
    const node = (over: object) => ({
        id: 'h',
        locationIds: ['cave'],
        requires: {},
        excludes: {},
        reveals: [],
        isPlotSpoiler: false,
        tiers: { '1': 'a', '2': 'b' },
        ...over,
    });
    const read = (over: object) =>
        HintGraphSchema.safeParse({ schemaVersion: 1, gameId: 'g', hints: [node(over)] });

    it('CHAT-32: keeps a requires.when, and refuses one that is not a condition', () => {
        const when = { counter: 'chapter', gte: 3 };
        const parsed = read({ requires: { when } });
        expect(parsed.success && parsed.data.hints[0]?.requires.when).toEqual(when);
        expect(read({ requires: { when: { chapter: 3 } } }).success).toBe(false);
        expect(read({ requires: { when: { ref: 'story' } } }).success).toBe(false);
    });

    it('CHAT-33: an empty locationIds is read with a when, and refused without one, saying why', () => {
        expect(read({ locationIds: [], requires: { when: { flag: 'f' } } }).success).toBe(true);
        const refused = read({ locationIds: [] });
        expect(refused.success).toBe(false);
        expect(refused.error?.issues[0]?.message).toMatch(/never show.*when/);
        expect(refused.error?.issues[0]?.path).toEqual(['hints', 0, 'locationIds']);
    });
});
