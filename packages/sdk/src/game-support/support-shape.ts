import { z } from 'zod';
import { isSafeGameId, NAME_MAX_CHARS, textField } from './support-text.js';

/*
 * The shape of a game's support record, once, with the type of each feature flag left to the
 * caller: `z.boolean()` is the README YAML's (`GameSupportSchema`, what the code check compares),
 * the three-word `Feature` is `support.json`'s (`support-file.ts`). One shape, so the two can't
 * drift apart.
 */

export const SUPPORT_VERIFICATIONS = [
    'live_played',
    'live_route',
    'tas_verified',
    /* runs of memory-card saves shared online (memory-offsets.md, "What each verification
     * label means"): the GameCube's and the PS3's route, sdk 0.5.9 */
    'shared_save',
    'attract_only',
    'unit_only',
] as const;

export const SupportVerificationSchema = z.enum(SUPPORT_VERIFICATIONS);

export const SupportBuildSchema = z.object({
    id: textField(NAME_MAX_CHARS).refine(
        id => !/[`\n\r]/.test(id),
        'must be one line without backticks',
    ),
    label: textField(NAME_MAX_CHARS),
    verification: SupportVerificationSchema,
});

export function supportShape<Flag extends z.ZodTypeAny>(flag: Flag) {
    return z.object({
        gameId: z
            .string()
            .refine(isSafeGameId, 'must be a plain folder name: no /, \\ or .., no leading dot'),
        title: textField(NAME_MAX_CHARS),
        builds: z.array(SupportBuildSchema).min(1),
        map: z.object({
            status: z.enum(['done', 'partial', 'puzzle_panel', 'open']),
            assetSource: z.enum(['local_rom', 'local_files', 'registry', 'none']),
            geometry: z.enum([
                '3d_mesh',
                'textured_2d',
                'vector_surfaces',
                'vector_walls',
                'route_lanes',
                'none',
            ]),
            layers: z.enum(['multi_floor', 'per_room', 'mode_switched', 'single', 'none']),
            controls: z.object({ panZoom: flag, rotate2d: flag, tilt3d: flag }),
            player: z.object({ position: flag, heading: flag, roomOrFloor: flag }),
            actors: z.object({
                enemies: z.enum(['tokens', 'dots', 'none']),
                npcs: z.enum(['tokens', 'dots', 'none']),
                rivalsOrPlayers: z.enum(['dots', 'none']),
            }),
            pins: z.object({
                exits: flag,
                collectiblesOrItems: flag,
                objectives: flag,
                /* plain `kind: 'poi'` pins with no done state (vehicles, signposts, shops): required,
                 * so a pack upgrading the sdk says whether it has them rather than reading as "no" */
                pointsOfInterest: flag,
                autoHideCollected: flag,
                customNotes: flag,
                wayfinding: flag,
            }),
        }),
        panels: z.object({
            vitals: z.array(textField(NAME_MAX_CHARS)),
            inventory: z.object({
                items: z.enum(['full', 'partial', 'none']),
                equipment: flag,
                counters: flag,
                /** extracted_hd: a port's HD pack; rom: decoded from the game's own files (a
                 * cartridge ROM's HUD and menu pictures); glyphs: drawn by the app; none */
                icons: z.enum(['extracted_hd', 'rom', 'glyphs', 'none']),
            }),
            missions: z.object({ main: flag, side: flag, collectibles: flag }),
            reference: z.array(textField(NAME_MAX_CHARS)),
            timelines: flag,
            ai: z.object({
                stateFacts: flag,
                chips: flag,
                curatedHints: flag,
                wayfindNudges: flag,
            }),
        }),
    });
}
