import { z } from 'zod';
import { boundedId, boundedText, STATE_LIMITS } from './state-limits.js';

/*
 * Views a pack computes from the live state. The daemon runs the pack's code and streams the result
 * (`pack:views`), so the web app renders them without running any game code.
 */

export const StatusStripViewSchema = z
    .object({
        label: boundedText(),
        /** spelled out ("Kills 3/24"): shown where the strip has room */
        detail: boundedText().optional(),
        /** the same in shorthand ("K 3/24"), shown instead on a strip under 440 px wide (a
         * phone); without it `detail` shows everywhere (sdk 0.3.38; an older core drops it and
         * shows `detail`) */
        detailShort: boundedText().optional(),
        right: boundedText().optional(),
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
    id: boundedId(),
    title: boundedText(),
    subtitle: boundedText().optional(),
    entries: z
        .array(
            z.object({
                id: boundedId(),
                title: boundedText(),
                when: boundedText(),
                detail: boundedText().optional(),
                status: z.enum(['done', 'now', 'soon', 'later', 'missed']),
                ask: boundedText().optional(),
            }),
        )
        .max(STATE_LIMITS.timelineEntries),
});
export type TimelineView = z.infer<typeof TimelineViewSchema>;

export const PackViewsSchema = z.object({
    /** facts about the live state for the AI prompt (plain sentences/phrases) */
    facts: z.array(boundedText()).max(STATE_LIMITS.facts),
    /** a thin status strip under the tab bar (e.g. MM's clock and Moonfall countdown) */
    statusStrip: StatusStripViewSchema.nullable(),
    /** named timelines under Missions → side (e.g. the Bombers' Notebook schedule) */
    timelines: z.array(TimelineViewSchema).max(STATE_LIMITS.timelines),
});
export type PackViews = z.infer<typeof PackViewsSchema>;
