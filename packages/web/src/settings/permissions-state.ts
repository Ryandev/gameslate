import { z } from 'zod';
import { hashOfPlace, PERMISSIONS_PREFIX } from './settings-route.js';

/*
 * What `GET /api/permissions` sends (packages/daemon/src/attach/permission-view.ts), read once at
 * the boundary. The page works out nothing from it: the status and each switch are the PC's
 * (SETTINGS-391).
 */

const SwitchSchema = z.object({ on: z.boolean(), usable: z.boolean() });

const GameSchema = z.object({
    gameId: z.string(),
    title: z.string(),
    plugin: z.object({ id: z.string(), name: z.string() }),
    status: z.enum(['allowed', 'partly-allowed', 'blocked', 'asks-first']),
    problem: z.string().nullable(),
    /** Remove left it to agree to its plugin's files again before a map build (SETTINGS-426) */
    filesAgain: z.boolean(),
    switches: z.object({
        read: SwitchSchema,
        live: SwitchSchema,
        folders: z.array(
            SwitchSchema.extend({
                folder: z.string(),
                sharedWith: z.array(z.object({ gameId: z.string(), title: z.string() })),
            }),
        ),
    }),
});

export const PermissionsListingSchema = z.object({
    problem: z.string().nullable(),
    games: z.array(GameSchema),
});

export type PermissionsListing = z.infer<typeof PermissionsListingSchema>;
export type GamePermissions = PermissionsListing['games'][number];

/** The status as the page says it: the four words (SETTINGS-391). */
export const STATUS_WORD: Record<GamePermissions['status'], string> = {
    allowed: 'Allowed',
    'partly-allowed': 'Partly allowed',
    blocked: 'Blocked',
    'asks-first': 'Asks first',
};

/** The hash of a game's page; `#settings/permissions` for none. */
export const hashOfPermissionGame = (gameId: string | null): string =>
    gameId === null ? hashOfPlace('permissions') : `${PERMISSIONS_PREFIX}${gameId}`;
