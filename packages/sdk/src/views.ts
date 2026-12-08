import { z } from 'zod';

/*
 * Views a pack computes from the live state. The daemon runs the pack's code and streams the result
 * (`pack:views`), so the web app renders them without running any game code.
 */

export const StatusStripViewSchema = z
    .object({
        label: z.string(),
        /** spelled out ("Kills 3/24"): shown where the strip has room */
        detail: z.string().optional(),
        /** the same in shorthand ("K 3/24"), shown instead on a strip under 440 px wide (a
         * phone); without it `detail` shows everywhere (sdk 0.3.38; an older core drops it and
         * shows `detail`) */
        detailShort: z.string().optional(),
        right: z.string().optional(),
        /** 0..100 */
        progressPct: z.number().min(0).max(100).optional(),
        tone: z.enum(['normal', 'warning']).optional(),
        icon: z.enum(['day', 'night']).optional(),
    })
    .refine(strip => strip.detailShort === undefined || strip.detail !== undefined, {
        message: 'detailShort is the shorthand of detail: give detail too',
        path: ['detailShort'],
    });
export type StatusStripView = z.infer<typeof StatusStripViewSchema>;

export const TimelineViewSchema = z.object({
    id: z.string(),
    title: z.string(),
    subtitle: z.string().optional(),
    entries: z.array(
        z.object({
            id: z.string(),
            title: z.string(),
            when: z.string(),
            detail: z.string().optional(),
            status: z.enum(['done', 'now', 'soon', 'later', 'missed']),
            ask: z.string().optional(),
        }),
    ),
});
export type TimelineView = z.infer<typeof TimelineViewSchema>;

export const PackViewsSchema = z.object({
    /** facts about the live state for the AI prompt (plain sentences/phrases) */
    facts: z.array(z.string()),
    /** a thin status strip under the tab bar (e.g. MM's clock and Moonfall countdown) */
    statusStrip: StatusStripViewSchema.nullable(),
    /** named timelines under Missions → side (e.g. the Bombers' Notebook schedule) */
    timelines: z.array(TimelineViewSchema),
});
export type PackViews = z.infer<typeof PackViewsSchema>;
