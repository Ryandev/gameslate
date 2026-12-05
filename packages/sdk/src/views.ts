import { z } from 'zod';

/*
 * Views a pack computes from the live state. The daemon runs the pack's code and streams the result
 * (`pack:views`), so the web app renders them without running any game code.
 */

export const StatusStripViewSchema = z.object({
    label: z.string(),
    detail: z.string().optional(),
    right: z.string().optional(),
    /** 0..100 */
    progressPct: z.number().min(0).max(100).optional(),
    tone: z.enum(['normal', 'warning']).optional(),
    icon: z.enum(['day', 'night']).optional(),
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
