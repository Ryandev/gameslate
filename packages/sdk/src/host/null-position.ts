import { z } from 'zod';

/* a poll's player position, before the schema: its coordinates as the JSON gave them */
const RawPositionSchema = z.object({ position: z.record(z.string(), z.unknown()) }).passthrough();
const COORDINATES = ['x', 'y', 'z', 'headingDeg'] as const;

/**
 * MAP-11: a player position whose coordinate came through JSON as null (a NaN read while the game
 * loads, or an Infinity: JSON makes both null) is no position, and the rest of the reading is
 * kept. A plugin built with sdk 0.4.5 already sends it as no position (its guest,
 * `unreadPositionToNone`); this catches one built with an older sdk. Anything else still meets
 * the schema: an actor's null coordinate refuses the reading.
 */
export function nullPositionToNone(raw: unknown): { state: unknown; unread: boolean } {
    const parsed = RawPositionSchema.safeParse(raw);
    if (!parsed.success) return { state: raw, unread: false };
    const { position } = parsed.data;
    if (!COORDINATES.some(k => position[k] === null)) return { state: raw, unread: false };
    return { state: { ...parsed.data, position: null }, unread: true };
}
