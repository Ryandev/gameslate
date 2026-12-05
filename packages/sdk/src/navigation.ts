import { z } from 'zod';
import { ConditionSchema } from './condition.js';

/*
 * Where the player can walk on one map floor, for routing in the browser: areas (with their
 * outline, to find which one a point is in) and one-way links between them through an opening.
 * A pack's extractor produces it from the game's level data (local-assets navs/<layerId>.json);
 * the UI plans routes over it without knowing the game. Coordinates are world x and z (the map's
 * ground plane); heights are world y.
 */

const Point = z.tuple([z.number(), z.number()]);

export const NavAreaSchema = z.object({
    /** floor height (world y) */
    floor: z.number(),
    /** closed outlines as flat [x0, z0, x1, z1, …] lists; a point is inside by the even-odd rule */
    loops: z.array(z.array(z.number())),
    /** walking here costs this many times the distance (e.g. a damaging floor); default 1 */
    costFactor: z.number().positive().optional(),
});
export type NavArea = z.infer<typeof NavAreaSchema>;

export const NavLinkSchema = z.object({
    from: z.number().int().nonnegative(),
    to: z.number().int().nonnegative(),
    /** the opening's two ends (x, z); a route crosses somewhere along it */
    a: Point,
    b: Point,
    /** how it's crossed: walk, drop off a ledge (no way back), a door, a lift, a teleporter */
    kind: z.enum(['walk', 'drop', 'door', 'lift', 'teleport']),
    /** for a teleporter: where it puts the player */
    dest: Point.optional(),
    /** only passable while this holds (e.g. carrying the right key); the UI evaluates it live */
    requires: ConditionSchema.optional(),
    /** what `requires` means, for telling the player ("the blue key") */
    requiresLabel: z.string().optional(),
});
export type NavLink = z.infer<typeof NavLinkSchema>;

export const NavGraphSchema = z.object({
    schemaVersion: z.literal(1),
    areas: z.array(NavAreaSchema),
    links: z.array(NavLinkSchema),
});
export type NavGraph = z.infer<typeof NavGraphSchema>;
