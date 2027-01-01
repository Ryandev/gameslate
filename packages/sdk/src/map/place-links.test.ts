import { describe, expect, it } from 'vitest';
import {
    GameManifestSchema,
    LandmarkSchema,
    MapLayerSchema,
    type GameManifest,
    type MapLayer,
} from '../registry-schema.js';
import * as sdk from '../index.js';
import {
    layerViewBox,
    placeLayers,
    pinStandsOn,
    placeLinkProblems,
    placePinMarked,
    placeToOpen,
} from './place-links.js';

/* MAP-490 to MAP-498 (#794): a pin that opens a place, floors shared by the game, a floor's own
 * canvas shape, and Next on the pin of its place. */

const pin = { id: 'p1', label: 'Water Temple', world: [0, 0, 0] };
const pinAt = (id: string, over: object = {}) => ({
    id,
    label: id,
    world: [1, 0, 1] as [number, number, number],
    ...over,
});
const layerOf = (id: string, over: Partial<MapLayer> = {}): MapLayer => ({
    id,
    name: id,
    priority: 0,
    rooms: [],
    svg: `${id}.svg`,
    affine: [1, 0, 0, 0, -1, 0],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [pinAt('a'), pinAt('b'), pinAt('c')],
    ...over,
});
const placeOf = (layers: MapLayer[] | null) => ({
    name: 'A place',
    ...(layers
        ? { map: { viewBox: [100, 100] as [number, number], hysteresisMs: 500, layers } }
        : {}),
});
const manifestOf = (over: object = {}, places = ['hyrule', 'temple']) => ({
    schemaVersion: 1 as const,
    gameId: 'zelda',
    requiresStateSchema: 1,
    title: 'Zelda',
    capabilities: [],
    locations: Object.fromEntries(places.map(id => [id, placeOf([layerOf(`${id}_f1`)])])),
    items: {},
    ...over,
});

describe('MAP-490: a pin may name the place it opens', () => {
    it('keeps an optional opensPlace, and a pin without one reads as before', () => {
        expect(LandmarkSchema.parse({ ...pin, opensPlace: 'temple' }).opensPlace).toBe('temple');
        expect(LandmarkSchema.parse(pin)).not.toHaveProperty('opensPlace');
    });
    it('refuses an empty place id', () => {
        expect(LandmarkSchema.safeParse({ ...pin, opensPlace: '' }).success).toBe(false);
    });
});

describe('MAP-491: a place a pin opens must be a place of the game', () => {
    const withPin = (opens: string, where: 'own' | 'shared') => {
        const bad = layerOf('x', {
            landmarks: [pinAt('a', { opensPlace: opens }), pinAt('b'), pinAt('c')],
        });
        return where === 'own'
            ? manifestOf({ locations: { hyrule: placeOf([bad]), temple: placeOf([layerOf('t')]) } })
            : manifestOf({ sharedLayers: [bad] });
    };
    it.each(['own', 'shared'] as const)('%s floor: a known place passes', where => {
        expect(GameManifestSchema.safeParse(withPin('temple', where)).success).toBe(true);
    });
    it.each(['own', 'shared'] as const)('%s floor: an unknown place fails, in words', where => {
        const r = GameManifestSchema.safeParse(withPin('tmple', where));
        expect(r.success).toBe(false);
        expect(r.error?.issues.map(i => i.message).join('|')).toContain(
            'pin "a" opens "tmple", which is no place',
        );
    });
    it('placeLinkProblems lists them', () => {
        const m = GameManifestSchema.parse(manifestOf());
        expect(placeLinkProblems(m)).toEqual([]);
    });
});

describe('MAP-492: the place a pin offers "Open map" for', () => {
    const opens = { opensPlace: 'temple' };
    const has = (id: string) => id === 'temple';
    it('is the place when it has a map and the level names the pin', () => {
        expect(placeToOpen(opens, has, true)).toBe('temple');
    });
    it.each([
        ['a place with no map', { opensPlace: 'ruins' }, true],
        ['a pin the level holds back', opens, false],
        ['a pin that opens nothing', {}, true],
    ])('is null for %s', (_n, p, named) => {
        expect(placeToOpen(p, has, named)).toBeNull();
    });
});

describe('MAP-493: Next marks the pin of its place', () => {
    const opens = { opensPlace: 'temple' };
    const reached = (id: string) => id === 'temple';
    it('marks where the place is reached or the level allows it', () => {
        expect(placePinMarked(opens, { locationId: 'temple', pinId: 'x' }, reached)).toBe(true);
        expect(placePinMarked(opens, { locationId: 'temple' }, () => false)).toBe(false);
    });
    it('marks nothing for another place, no place, no Next, or a pin that opens none', () => {
        expect(placePinMarked(opens, { locationId: 'hyrule' }, () => true)).toBe(false);
        expect(placePinMarked(opens, { pinId: 'x' }, () => true)).toBe(false);
        expect(placePinMarked(opens, null, () => true)).toBe(false);
        expect(placePinMarked(opens, undefined, () => true)).toBe(false);
        expect(placePinMarked({}, { locationId: 'temple' }, () => true)).toBe(false);
    });
});

describe('MAP-494: a floor may have its own canvas shape', () => {
    it('accepts two positive numbers, refuses the rest', () => {
        const ok = MapLayerSchema.safeParse({ ...layerOf('w'), viewBox: [1600, 900] });
        expect(ok.success).toBe(true);
        for (const bad of [[0, 900], [-1, 9], [100]]) {
            expect(MapLayerSchema.safeParse({ ...layerOf('w'), viewBox: bad }).success).toBe(false);
        }
    });
    it("is the floor's, else the place's", () => {
        const map = { viewBox: [100, 100] as [number, number] };
        expect(layerViewBox(map, { viewBox: [1600, 900] })).toEqual([1600, 900]);
        expect(layerViewBox(map, {})).toEqual([100, 100]);
    });
});

describe('MAP-495, MAP-496: floors shared by the game', () => {
    const whole = layerOf('whole', { name: 'Whole map' });
    it("are offered after a place's own floors, in every place with a map", () => {
        const m = GameManifestSchema.parse(
            manifestOf({
                sharedLayers: [whole],
                locations: { ...manifestOf().locations, bare: placeOf(null) },
            }),
        );
        expect(placeLayers(m, 'hyrule').map(l => l.id)).toEqual(['hyrule_f1', 'whole']);
        expect(placeLayers(m, 'temple').map(l => l.id)).toEqual(['temple_f1', 'whole']);
        expect(placeLayers(m, 'bare')).toEqual([]);
        expect(placeLayers(m, 'nowhere')).toEqual([]);
    });
    it('with places, only in those', () => {
        const m = GameManifestSchema.parse(
            manifestOf({ sharedLayers: [{ ...whole, places: ['temple'] }] }),
        );
        expect(placeLayers(m, 'hyrule').map(l => l.id)).toEqual(['hyrule_f1']);
        expect(placeLayers(m, 'temple').map(l => l.id)).toEqual(['temple_f1', 'whole']);
    });
    it.each([
        ['an empty places', { ...whole, places: [] }],
        ['an unknown place', { ...whole, places: ['ruins'] }],
    ])('refuses %s', (_n, shared) => {
        expect(GameManifestSchema.safeParse(manifestOf({ sharedLayers: [shared] })).success).toBe(
            false,
        );
    });
    it('refuses two shared floors of one id, and one that is a floor of a place it is in', () => {
        const twice = manifestOf({ sharedLayers: [whole, whole] });
        expect(GameManifestSchema.safeParse(twice).success).toBe(false);
        const clash = manifestOf({ sharedLayers: [layerOf('hyrule_f1')] });
        const r = GameManifestSchema.safeParse(clash);
        expect(r.success).toBe(false);
        expect(JSON.stringify(r.error?.issues)).toContain('hyrule_f1');
        const apart = manifestOf({
            sharedLayers: [{ ...layerOf('hyrule_f1'), places: ['temple'] }],
        });
        expect(GameManifestSchema.safeParse(apart).success).toBe(true);
    });
});

describe('MAP-497: a game that uses none of it is read as before', () => {
    it('adds no key, and gives each place its own floors exactly', () => {
        const raw = manifestOf();
        const m: GameManifest = GameManifestSchema.parse(raw);
        expect(m).not.toHaveProperty('sharedLayers');
        expect(JSON.stringify(m)).not.toContain('opensPlace');
        expect(m.locations.hyrule?.map?.layers[0]).not.toHaveProperty('viewBox');
        expect(placeLayers(m, 'hyrule')).toEqual(m.locations.hyrule?.map?.layers);
        expect(
            JSON.parse(JSON.stringify(GameManifestSchema.parse(JSON.parse(JSON.stringify(m))))),
        ).toEqual(JSON.parse(JSON.stringify(m)));
    });
    it('a Castlevania-shaped game (a Whole map floor in each place, goal pins) is unchanged', () => {
        const whole = (id: string) =>
            layerOf(`${id}_whole`, {
                name: 'Whole map',
                landmarks: [
                    pinAt('a', { goal: { locationId: id, pinId: 'x' } }),
                    pinAt('b'),
                    pinAt('c'),
                ],
            });
        const raw = manifestOf({
            locations: {
                hyrule: placeOf([layerOf('l1'), whole('hyrule')]),
                temple: placeOf([whole('temple')]),
            },
        });
        const m = GameManifestSchema.parse(raw);
        expect(placeLayers(m, 'hyrule').map(l => l.id)).toEqual(['l1', 'hyrule_whole']);
        expect(JSON.parse(JSON.stringify(m)).locations).toEqual(
            JSON.parse(JSON.stringify(raw)).locations,
        );
    });
});

describe("MAP-498: exported from the sdk's entry", () => {
    it('has the five', () => {
        expect(sdk.placeToOpen).toBe(placeToOpen);
        expect(sdk.placePinMarked).toBe(placePinMarked);
        expect(sdk.placeLayers).toBe(placeLayers);
        expect(sdk.layerViewBox).toBe(layerViewBox);
        expect(sdk.placeLinkProblems).toBe(placeLinkProblems);
    });
});

describe('MAP-503 to MAP-506: a pin that stands for more places', () => {
    const stands = { opensPlace: 'temple', standsFor: ['dungeon', 'house'] };
    it('MAP-503: keeps a non-empty list of ids, refuses an empty list or id', () => {
        expect(LandmarkSchema.parse({ ...pin, standsFor: ['a'] }).standsFor).toEqual(['a']);
        expect(LandmarkSchema.parse(pin)).not.toHaveProperty('standsFor');
        expect(LandmarkSchema.safeParse({ ...pin, standsFor: [] }).success).toBe(false);
        expect(LandmarkSchema.safeParse({ ...pin, standsFor: [''] }).success).toBe(false);
    });
    it('MAP-504: pinStandsOn is its place or any it stands for', () => {
        expect(pinStandsOn(stands, 'temple')).toBe(true);
        expect(pinStandsOn(stands, 'house')).toBe(true);
        expect(pinStandsOn(stands, 'hyrule')).toBe(false);
        expect(pinStandsOn({}, 'temple')).toBe(false);
        expect(pinStandsOn({ standsFor: ['x'] }, 'x')).toBe(true);
    });
    it('MAP-505: Next in a stood-for place marks the pin where both places are reached', () => {
        const asked: string[] = [];
        const reached = (id: string) => (asked.push(id), true);
        expect(placePinMarked(stands, { locationId: 'dungeon' }, reached)).toBe(true);
        expect(asked.sort()).toEqual(['dungeon', 'temple']);
        const only = (ids: string[]) => (id: string) => ids.includes(id);
        expect(placePinMarked(stands, { locationId: 'dungeon' }, only(['temple']))).toBe(false);
        expect(placePinMarked(stands, { locationId: 'dungeon' }, only(['dungeon']))).toBe(false);
        expect(placePinMarked(stands, { locationId: 'temple' }, only(['temple']))).toBe(true);
        expect(placePinMarked(stands, { locationId: 'elsewhere' }, () => true)).toBe(false);
        expect(placePinMarked(stands, null, () => true)).toBe(false);
        expect(placePinMarked({ standsFor: ['x'] }, { locationId: 'x' }, id => id === 'x')).toBe(
            true,
        );
    });
    const on = (pins: object[], where: 'own' | 'shared' = 'own') => {
        const l = layerOf('x', {
            landmarks: [...pins.map((p, i) => pinAt(`p${i}`, p)), pinAt('b'), pinAt('c')],
        });
        return GameManifestSchema.safeParse(
            where === 'own'
                ? manifestOf({
                      locations: { hyrule: placeOf([l]), temple: placeOf([layerOf('t')]) },
                  })
                : manifestOf({ sharedLayers: [l] }),
        );
    };
    const said = (r: ReturnType<typeof on>) => r.error?.issues.map(i => i.message).join('|') ?? '';
    it.each(['own', 'shared'] as const)(
        'MAP-506 %s floor: unknown place and double naming',
        where => {
            expect(on([{ opensPlace: 'temple', standsFor: ['hyrule'] }], where).success).toBe(true);
            expect(said(on([{ standsFor: ['nowhere'] }], where))).toContain('stands for "nowhere"');
            const twice = on([{ opensPlace: 'temple' }, { standsFor: ['temple'] }], where);
            expect(twice.success).toBe(false);
            expect(said(twice)).toContain('place "temple" is named by two pins');
            expect(on([{ opensPlace: 'temple', standsFor: ['temple'] }], where).success).toBe(true);
        },
    );
    it('MAP-506: is exported from the entry', () => {
        expect(sdk.pinStandsOn).toBe(pinStandsOn);
    });
});

describe('MAP-637, MAP-638 (#1409): a way out may name the floor it leads to', () => {
    const doorWith = (over: object) =>
        layerOf('x', {
            landmarks: [pinAt('door', { kind: 'exit', ...over }), pinAt('b'), pinAt('c')],
        });
    const said = (r: { error?: { issues: { message: string }[] } }) =>
        r.error?.issues.map(i => i.message).join('|') ?? '';
    const inHyrule = (over: object) =>
        GameManifestSchema.safeParse(
            manifestOf({
                locations: {
                    hyrule: placeOf([doorWith(over), layerOf('h2')]),
                    temple: placeOf([layerOf('t1'), layerOf('t2')]),
                },
            }),
        );

    it('MAP-637: keeps an optional opensFloor; a pin without one reads as before', () => {
        expect(LandmarkSchema.parse({ ...pin, opensFloor: 'f2' }).opensFloor).toBe('f2');
        expect(LandmarkSchema.parse(pin)).not.toHaveProperty('opensFloor');
        expect(LandmarkSchema.safeParse({ ...pin, opensFloor: '' }).success).toBe(false);
    });

    it('MAP-638: a floor of this place, or of the place opened, passes', () => {
        expect(inHyrule({ opensFloor: 'h2' }).success).toBe(true);
        expect(inHyrule({ opensPlace: 'temple', opensFloor: 't2' }).success).toBe(true);
    });

    it('MAP-638: a floor the place does not have fails, naming the pin, the floor and the place', () => {
        const here = inHyrule({ opensFloor: 't2' });
        expect(here.success).toBe(false);
        expect(said(here)).toContain(
            'pin "door" opens floor "t2", which place hyrule does not have',
        );
        const there = inHyrule({ opensPlace: 'temple', opensFloor: 'h2' });
        expect(said(there)).toContain(
            'pin "door" opens floor "h2", which place temple does not have',
        );
    });

    it('MAP-638: a shared floor is one the place offers', () => {
        const shared = (over: object) =>
            GameManifestSchema.safeParse(
                manifestOf({
                    sharedLayers: [layerOf('sky')],
                    locations: {
                        hyrule: placeOf([doorWith(over)]),
                        temple: placeOf([layerOf('t1')]),
                    },
                }),
            );
        expect(shared({ opensFloor: 'sky' }).success).toBe(true);
        expect(shared({ opensFloor: 'moon' }).success).toBe(false);
    });

    it('MAP-638: on a shared floor with no opensPlace, every place that offers it needs the floor', () => {
        const onShared = (floor: string) =>
            GameManifestSchema.safeParse(
                manifestOf({
                    sharedLayers: [
                        { ...doorWith({ opensFloor: floor }), places: ['hyrule', 'temple'] },
                    ],
                    locations: {
                        hyrule: placeOf([layerOf('g1'), layerOf('g2')]),
                        temple: placeOf([layerOf('g1')]),
                    },
                }),
            );
        expect(onShared('g1').success).toBe(true);
        const r = onShared('g2');
        expect(r.success).toBe(false);
        expect(said(r)).toContain('opens floor "g2", which place temple does not have');
    });
});
