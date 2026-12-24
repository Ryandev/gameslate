import { z } from 'zod';
import { CatalogueSchema } from '../catalogue/catalogue.js';
import { PackThemeSchema } from '../theme/theme.js';
import {
    createPackViewContext,
    type LocationNames,
    type MissionLabels,
    type PackViewContext,
} from '../mission-labels.js';
import type { GameState } from '../types.js';
import type { PackViews, StatusStripView, TimelineView } from '../views.js';

/**
 * A pack's data: everything the web app needs about one game that doesn't depend on the live
 * state. The daemon serves it (`/api/packs/<gameId>`); shared code never branches on `id`.
 */
export const PackDataSchema = z.object({
    id: z.string(),
    title: z.string(),
    catalogue: CatalogueSchema,
    /** Scale of the game's world coordinates, for distances shown to the player and the AI. */
    world: z.object({
        unitsPerMeter: z.number().positive(),
        /** true when +Z points north (Doom); otherwise +Z points south (the Zelda ports). */
        northIsPositiveZ: z.boolean().optional(),
    }),
    /** Panels the game leaves out because they wouldn't help its player. */
    panels: z
        .object({
            /** false: play has no space to map (a single-screen puzzle); the map panel isn't offered */
            map: z.boolean().optional(),
        })
        .optional(),
    /** the game's colours and logo in the app (sdk 0.4.1; an older core ignores it) */
    theme: PackThemeSchema.optional(),
});
export type PackData = z.infer<typeof PackDataSchema>;

/** A pack's data as the daemon serves it, with what the core knows about the game. */
export const ServedPackDataSchema = PackDataSchema.extend({
    /** a loaded plugin's asset code builds this game's maps and assets from the player's own
     * files (the cog's build button) */
    buildsAssets: z.boolean(),
    /** why the mission labels extracted on this PC aren't shown (a labels file that is broken,
     * or built for another version of the pack): the titles are the committed ones until the
     * player rebuilds the game's assets */
    missionLabelsProblem: z.string().optional(),
});
export type ServedPackData = z.infer<typeof ServedPackDataSchema>;

/**
 * Everything about one game, as a plugin exports it from its live.ts: its data, plus code the
 * daemon runs over the live state to produce `PackViews`.
 */
export interface GamePack extends PackData {
    /** Facts about the live state for the AI prompt (plain sentences/phrases). Name a mission
     * with `context.missionTitle(id)`, so the AI sees the title the app shows. */
    describeState?: (state: GameState, context?: PackViewContext) => string[];
    /** Optional UI extras that don't fit the generic catalogue (rendered by generic widgets). */
    ui?: PackUi;
}

export interface PackUi {
    statusStrip?: (state: GameState, context?: PackViewContext) => StatusStripView | null;
    timelines?: (state: GameState, context?: PackViewContext) => TimelineView[];
}

/** The data part of a pack, without its code. */
export function packToData(pack: GamePack): PackData {
    return {
        id: pack.id,
        title: pack.title,
        catalogue: pack.catalogue,
        world: pack.world,
        ...(pack.panels ? { panels: pack.panels } : {}),
        ...(pack.theme ? { theme: pack.theme } : {}),
    };
}

/** Runs a pack's code over the live state, with the mission labels extracted for its game (none:
 * the committed titles, as in a plugin's own tests). */
export function packViewsFor(
    pack: GamePack,
    state: GameState,
    missionLabels: MissionLabels = {},
    locationNames: LocationNames = {},
): PackViews {
    const context = createPackViewContext(pack.catalogue, missionLabels, locationNames);
    return {
        facts: pack.describeState?.(state, context) ?? [],
        statusStrip: pack.ui?.statusStrip?.(state, context) ?? null,
        timelines: pack.ui?.timelines?.(state, context) ?? [],
    };
}
