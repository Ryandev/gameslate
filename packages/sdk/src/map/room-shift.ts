import { z } from 'zod';
import type { MapLayer } from '../registry.js';
import type { Position3D } from '../types.js';

/*
 * MAP-621, MAP-622: where each room of a floor lies, for a game that reports the player's place as
 * a room's number and a spot in the room's own units. The plugin's build fills it in on the
 * player's PC (the table is the disc's, never committed).
 */

export const RoomShiftSchema = z.record(
    z.string().regex(/^(0|-?[1-9]\d*)$/, 'a room number, written as a whole number'),
    z.tuple([z.number().finite(), z.number().finite()]),
);
/**
 * room number (as text) -> [x, z], in the room's own units, as the position's `x` and `z`: the first
 * is added to a spot's x and the second to its z (the page's second axis), before the floor's own
 * affine (scale and shift) is applied as for any spot.
 */
export type RoomShift = z.infer<typeof RoomShiftSchema>;

/** One line a problem: a shifted room that is not one of the floor's `rooms`. */
export function roomShiftProblems(
    roomShift: RoomShift,
    rooms: readonly number[],
    where: string,
): string[] {
    return Object.keys(roomShift)
        .filter(key => !rooms.includes(Number(key)))
        .map(key => `${where}: roomShift names room ${key}, which is not one of the floor's rooms`);
}

/** Where a thing in a room's own units goes on a floor (MAP-623, MAP-624): the spot to project. */
export type RoomPlace<T> = { kind: 'placed'; spot: T } | { kind: 'unplaced' };

/**
 * `roomId` undefined: a place given by the world (a pin), never shifted. `null`: something in a
 * room's own units that names no room. On a floor with `roomShift` a room it lacks, or none, is
 * unplaced; a room it has gives the spot moved by that room's [x, z], ready for the floor's affine.
 */
export function roomPlaceOn<T extends { x: number; z: number }>(
    layer: Pick<MapLayer, 'roomShift'>,
    spot: T & { roomId?: number | null | undefined },
): RoomPlace<T> {
    const table = layer.roomShift;
    const { roomId } = spot;
    if (table === undefined || roomId === undefined) return { kind: 'placed', spot };
    const shift =
        roomId === null || !Object.hasOwn(table, String(roomId))
            ? undefined
            : table[String(roomId)];
    return shift === undefined
        ? { kind: 'unplaced' }
        : { kind: 'placed', spot: { ...spot, x: spot.x + shift[0], z: spot.z + shift[1] } };
}

/**
 * The player's place as a world point on a floor (MAP-624): their spot moved by their room's shift,
 * which is a point in the frame the pins are in, so every distance, bearing, route start and note
 * takes it as any world point. A floor without `roomShift` gives the position itself; one with it
 * gives none when the room is not in the table or none is named.
 */
export function playerWorldPosition(
    layer: Pick<MapLayer, 'roomShift'>,
    position: Position3D,
): Position3D | undefined {
    if (layer.roomShift === undefined) return position;
    const place = roomPlaceOn(layer, { ...position, roomId: position.roomId ?? null });
    if (place.kind === 'unplaced') return undefined;
    /* the room is spent: a world point names none, so a projection never shifts it again */
    const { roomId: _spent, ...world } = place.spot;
    return world;
}
