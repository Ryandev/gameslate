import type { MapLayer } from '../registry-schema.js';
import type { Position3D } from '../types-schema.js';
import type { RoomShift } from './room-shift-schema.js';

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
