import { z } from 'zod';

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
