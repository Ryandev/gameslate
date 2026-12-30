import { z } from 'zod';
import type { MapLayer } from '../registry.js';

/*
 * MAP-615, MAP-616: where each room of a floor lies on the page, for a game that reports the
 * player's place as a room's number and a spot in the room's own units. The plugin's build fills
 * it in on the player's PC (the table is the disc's, never committed).
 */

export const RoomShiftSchema = z.record(
    z.string().regex(/^-?\d+$/, 'a room number, written as a whole number'),
    z.tuple([z.number().finite(), z.number().finite()]),
);
/** room number (as text) -> [du, dv], how far the room is moved on the page, in viewBox units */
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

/** Where a thing in a room's own units goes on a floor (MAP-617, MAP-618). */
export type RoomPlace =
    { kind: 'page' } | { kind: 'shifted'; du: number; dv: number } | { kind: 'unplaced' };

/**
 * `roomId` undefined: a place given by the world (a pin), never shifted. `null`: something in a room's
 * own units that names no room. On a floor with `roomShift` a room it lacks, or none, is unplaced.
 */
export function roomPlaceOn(
    layer: Pick<MapLayer, 'roomShift'>,
    roomId: number | null | undefined,
): RoomPlace {
    const table = layer.roomShift;
    if (table === undefined || roomId === undefined) return { kind: 'page' };
    const shift =
        roomId === null || !Object.hasOwn(table, String(roomId))
            ? undefined
            : table[String(roomId)];
    return shift === undefined
        ? { kind: 'unplaced' }
        : { kind: 'shifted', du: shift[0], dv: shift[1] };
}
