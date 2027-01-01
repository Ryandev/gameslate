import { describe, expect, it } from 'vitest';
import { mapPointToWorld, worldToMapPoint } from '../logic.js';
import { GameManifestSchema, MapLayerSchema, type MapLayer } from '../registry-schema.js';
import { playerWorldPosition, roomPlaceOn, roomShiftProblems } from './room-shift.js';

const lm = (id: string) => ({ id, label: id, world: [0, 0, 0] as [number, number, number] });
const layer: MapLayer = {
    id: 'f1',
    name: 'f1',
    priority: 0,
    rooms: [3, 7],
    svg: 'f1.svg',
    affine: [2, 0, 10, 0, 2, 20],
    headingOffsetDeg: 0,
    headingSign: 1,
    landmarks: [lm('a'), lm('b'), lm('c')],
};
const shifted = (roomShift: object): MapLayer => ({ ...layer, roomShift: roomShift as never });
const TABLE = { '3': [100, 0], '7': [0, 50] };
const spot = { x: 5, y: 0, z: 6, headingDeg: 90 };

const manifestOf = (l: object) => ({
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 1,
    title: 'G',
    capabilities: [],
    locations: {
        a: { name: 'A', map: { viewBox: [1000, 500], hysteresisMs: 500, layers: [l] } },
    },
    items: {},
});

describe('MAP-621: a layer may carry roomShift', () => {
    it('MAP-621: keeps roomShift, and a layer without it reads as before', () => {
        expect(MapLayerSchema.parse(shifted(TABLE)).roomShift).toEqual(TABLE);
        expect(MapLayerSchema.parse(layer)).not.toHaveProperty('roomShift');
    });

    it('MAP-621: a shared floor may carry it', () => {
        const parsed = GameManifestSchema.safeParse({
            ...manifestOf(layer),
            sharedLayers: [{ ...shifted(TABLE), id: 'whole', viewBox: [1000, 500] }],
        });
        expect(parsed.success).toBe(true);
    });
});

describe('MAP-622: what the registry refuses', () => {
    it.each([
        ['a key that is not a whole number', shifted({ r3: [1, 2] })],
        ['a key with a fraction', shifted({ '3.5': [1, 2] })],
        ['a shift of one number', shifted({ '3': [1] })],
        ['a shift of three numbers', shifted({ '3': [1, 2, 3] })],
        ['a key with a leading zero', shifted({ '007': [1, 2] })],
        ['a key of minus zero', shifted({ '-0': [1, 2] })],
        ['a key of 01', shifted({ '01': [1, 2] })],
        ['a shift that is not finite', shifted({ '3': [1, null] })],
    ])('MAP-622: refuses %s', (_name, l) => {
        expect(MapLayerSchema.safeParse(l).success).toBe(false);
    });

    it('MAP-622: refuses an Infinity the JSON can not carry but a plugin object can', () => {
        expect(MapLayerSchema.safeParse(shifted({ '3': [Infinity, 0] })).success).toBe(false);
    });

    it('MAP-622: a manifest refuses a room the floor does not list, and takes one it lists', () => {
        const bad = GameManifestSchema.safeParse(manifestOf(shifted({ '9': [1, 1] })));
        expect(bad.success).toBe(false);
        expect(JSON.stringify(bad.error?.issues)).toContain('room 9');
        expect(GameManifestSchema.safeParse(manifestOf(shifted(TABLE))).success).toBe(true);
    });

    it('MAP-622: roomShiftProblems names the floor and the room', () => {
        expect(roomShiftProblems({ '9': [1, 1] }, [3], 'a f1')).toEqual([
            "a f1: roomShift names room 9, which is not one of the floor's rooms",
        ]);
    });
});

describe('MAP-623: a room is placed by its own shift', () => {
    it('MAP-623: the same spot in two rooms lies apart by the difference of their shifts', () => {
        const l = shifted(TABLE);
        const a = worldToMapPoint(l, { ...spot, roomId: 3 });
        const b = worldToMapPoint(l, { ...spot, roomId: 7 });
        /* the shift is in the room's units, so the affine's scale of 2 doubles it */
        expect(a).toMatchObject({ u: 2 * (5 + 100) + 10, v: 2 * 6 + 20 });
        expect(b).toMatchObject({ u: 2 * 5 + 10, v: 2 * (6 + 50) + 20 });
        expect(a.screenHeadingDeg).toBe(b.screenHeadingDeg);
    });

    it('MAP-623: roomPlaceOn gives the spot moved by the room, as it was, or not placed', () => {
        const l = shifted(TABLE);
        expect(roomPlaceOn(l, { ...spot, roomId: 3 })).toEqual({
            kind: 'placed',
            spot: { ...spot, x: 105, roomId: 3 },
        });
        expect(roomPlaceOn(l, { ...spot, roomId: 7 })).toEqual({
            kind: 'placed',
            spot: { ...spot, z: 56, roomId: 7 },
        });
        expect(roomPlaceOn(l, spot)).toEqual({ kind: 'placed', spot });
        expect(roomPlaceOn(l, { ...spot, roomId: 9 })).toEqual({ kind: 'unplaced' });
        expect(roomPlaceOn(l, { ...spot, roomId: null })).toEqual({ kind: 'unplaced' });
        expect(roomPlaceOn(layer, { ...spot, roomId: 9 }).kind).toBe('placed');
        expect(roomPlaceOn(layer, { ...spot, roomId: null }).kind).toBe('placed');
    });

    it('MAP-623: a tap on the map is not shifted back: it gives the affine-only world point', () => {
        const l = shifted(TABLE);
        const p = worldToMapPoint(l, { ...spot, roomId: 3 });
        expect(mapPointToWorld(l, p.u, p.v)).toEqual([105, 0, 6]);
    });
});

describe('MAP-624: no room, no mark', () => {
    it('MAP-624: a room that is not in the table, or none named, is not placed', () => {
        const l = shifted(TABLE);
        for (const roomId of [9, null]) {
            const p = worldToMapPoint(l, { ...spot, roomId });
            expect(p.behindCamera).toBe(true);
            expect(Number.isNaN(p.u)).toBe(true);
        }
    });

    it('MAP-624: a point that names no room (a pin) is placed by the world, never shifted', () => {
        expect(worldToMapPoint(shifted(TABLE), spot)).toEqual(worldToMapPoint(layer, spot));
    });

    it('MAP-624: an old map is placed as before, with or without a room named', () => {
        const before = { u: 20, v: 32, screenHeadingDeg: 90 };
        expect(worldToMapPoint(layer, spot)).toEqual(before);
        expect(worldToMapPoint(layer, { ...spot, roomId: 3 })).toEqual(before);
        expect(worldToMapPoint(layer, { ...spot, roomId: null })).toEqual(before);
    });
});

describe('MAP-623: on a floor with a camera the shift goes before the camera', () => {
    /* a camera at the origin looking down +z: u = 100 x / z + 200, v = -100 y / z + 150 */
    const CAMERA: NonNullable<MapLayer['camera']> = [100, 0, 200, 0, 0, -100, 150, 0, 0, 0, 1, 0];
    const cam = (roomShift?: object): MapLayer => ({
        ...layer,
        camera: CAMERA,
        ...(roomShift ? { roomShift: roomShift as never } : {}),
    });

    it('MAP-623: a room is placed as the spot moved by its shift would be, in the camera’s own world', () => {
        const at = { x: 5, y: 1, z: 100, headingDeg: 0 };
        const moved = worldToMapPoint(cam(), { ...at, x: 55, z: 200 });
        const placed = worldToMapPoint(cam({ '3': [50, 100] }), { ...at, roomId: 3 });
        expect(placed).toEqual(moved);
        /* a shift added to the picture after the camera is another point */
        const flat = worldToMapPoint(cam(), at);
        expect(placed.u).not.toBeCloseTo(flat.u + 50, 3);
    });

    it('MAP-624: a room the table lacks is not on the picture, and says so by behindCamera', () => {
        const p = worldToMapPoint(cam({ '3': [50, 100] }), {
            x: 5,
            y: 1,
            z: 100,
            headingDeg: 0,
            roomId: 7,
        });
        expect(p.behindCamera).toBe(true);
        expect(Number.isNaN(p.u)).toBe(true);
    });
});

describe('MAP-624: the player as a world point', () => {
    const player = { ...spot, roomId: 3 };

    it('MAP-624: the spot moved by the room is the point the pins are in', () => {
        const l = shifted(TABLE);
        expect(playerWorldPosition(l, player)).toEqual({ x: 105, y: 0, z: 6, headingDeg: 90 });
        expect(playerWorldPosition(l, { ...player, roomId: 7 })).toEqual({
            x: 5,
            y: 0,
            z: 56,
            headingDeg: 90,
        });
    });

    it('MAP-624: no position where the room is not in the table, or none is named', () => {
        const l = shifted(TABLE);
        expect(playerWorldPosition(l, { ...player, roomId: 9 })).toBeUndefined();
        expect(playerWorldPosition(l, spot)).toBeUndefined();
    });

    it('MAP-624: a floor without the field gives the position itself', () => {
        expect(playerWorldPosition(layer, player)).toBe(player);
        expect(playerWorldPosition(layer, spot)).toBe(spot);
    });

    it('MAP-624: the world point lands where the shifted room does, with no shift left to add', () => {
        const world = playerWorldPosition(shifted(TABLE), player);
        expect(world).toBeDefined();
        expect(worldToMapPoint(layer, { ...world!, roomId: undefined })).toEqual(
            worldToMapPoint(shifted(TABLE), player),
        );
    });
});
