import { z } from 'zod';

/*
 * The daemon's plugin API for the cog (GET /api/plugins and the switch and job endpoints): what's
 * installed, each plugin's feature switches, and the extraction job, if any.
 */

const Feature = z.object({ available: z.boolean(), on: z.boolean() });

export const PluginViewSchema = z.object({
    id: z.string(),
    name: z.string(),
    version: z.string(),
    /** built and tested with another core version */
    untested: z.boolean(),
    features: z.object({ live: Feature, assets: Feature }),
    games: z.array(
        z.object({
            id: z.string(),
            title: z.string(),
            /** folders the player can build this game's maps from (only those that exist) */
            sources: z.array(z.object({ label: z.string(), folder: z.string() })),
        }),
    ),
});
export type PluginView = z.infer<typeof PluginViewSchema>;
export type PluginFeature = keyof PluginView['features'];

export const JobStatusSchema = z.object({
    id: z.number().int(),
    gameId: z.string(),
    folder: z.string(),
    state: z.enum(['running', 'done', 'failed', 'cancelled']),
    total: z.number().int(),
    done: z.number().int(),
    built: z.number().int(),
    /** assets skipped because an earlier run built them from the same code and inputs */
    upToDate: z.number().int(),
    failed: z.number().int(),
    /** the asset that finished last */
    current: z.string().optional(),
    /** the assets being built right now (several, across builder threads) */
    building: z.array(z.string()).optional(),
    notes: z.array(z.string()),
    failures: z.array(z.object({ label: z.string(), error: z.string() })),
    error: z.string().optional(),
});
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const PluginsResponseSchema = z.object({
    plugins: z.array(PluginViewSchema),
    job: JobStatusSchema.nullable(),
});
export type PluginsResponse = z.infer<typeof PluginsResponseSchema>;
