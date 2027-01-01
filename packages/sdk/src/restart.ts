import { z } from 'zod';

/*
 * Settings → Danger zone → Restart Mabel (docs/specs/steam-entry.md, STEAMENTRY-10): what the PC
 * tells a page about it. The page sends nothing but the press.
 */

/** GET /api/restart: whether something starts this Mabel again once it ends. */
export const RestartResponseSchema = z.object({ offered: z.boolean() });
export type RestartResponse = z.infer<typeof RestartResponseSchema>;
