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

/* what a game's record says besides its features: what the map is made of and what it lists */
const mapFacts = () =>
    z.object({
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
        actors: z.object({
            enemies: z.enum(['tokens', 'dots', 'none']),
            npcs: z.enum(['tokens', 'dots', 'none']),
            rivalsOrPlayers: z.enum(['dots', 'none']),
        }),
    });

/** extracted_hd: a port's HD pack; rom: decoded from the game's own files (a cartridge ROM's HUD
 * and menu pictures); glyphs: drawn by the app; none */
const ICONS = z.enum(['extracted_hd', 'rom', 'glyphs', 'none']);

/** The facts every record has, features aside: `gameId`, `title`, `builds`, the map's make and
 * the lists (`vitals`, `reference`) and the icons. Shared by the README YAML and `support.json`. */
export function supportFacts() {
    const [gameId, title] = [
        z
            .string()
            .refine(isSafeGameId, 'must be a plain folder name: no /, \\ or .., no leading dot'),
        textField(NAME_MAX_CHARS),
    ];
    return {
        gameId,
        title,
        builds: z.array(SupportBuildSchema).min(1),
        map: mapFacts(),
        vitals: z.array(textField(NAME_MAX_CHARS)),
        icons: ICONS,
        reference: z.array(textField(NAME_MAX_CHARS)),
    };
}

/** The README YAML's shape, with the type of each feature flag left to the caller (the YAML's
 * is a plain true or false): the old flags, which the code check compares with the built code. */
export function supportShape<Flag extends z.ZodTypeAny>(flag: Flag) {
    const facts = supportFacts();
    return z.object({
        gameId: facts.gameId,
        title: facts.title,
        builds: facts.builds,
        map: mapFacts().extend({
            controls: z.object({ panZoom: flag, rotate2d: flag, tilt3d: flag }),
            player: z.object({ position: flag, heading: flag, roomOrFloor: flag }),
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
            vitals: facts.vitals,
            inventory: z.object({
                items: z.enum(['full', 'partial', 'none']),
                equipment: flag,
                counters: flag,
                icons: facts.icons,
            }),
            missions: z.object({ main: flag, side: flag, collectibles: flag }),
            reference: facts.reference,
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
