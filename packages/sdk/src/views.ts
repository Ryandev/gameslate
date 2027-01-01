import { z } from 'zod';
import { entryFactProblems } from './facts.js';
import { rowPinOrderProblems } from './row-pins.js';
import { ViewRowPinsSchema } from './row-pins-schema.js';
import { STATE_LIMITS } from './state/state-limits.js';
import { boundedId, boundedText } from './state/state-limits-schema.js';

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

/* RewardSchema (facts.ts) with a view's bounds: a pack's views come from its sandboxed code */
const TimelineRewardSchema = z.union([
    boundedText().min(1),
    z
        .array(z.object({ count: z.number().int().min(1), text: boundedText().min(1) }).strict())
        .min(1)
        .max(STATE_LIMITS.rewardTiers),
]);

/* StepShowSchema (guide.ts) with a view's bounds (MISSIONS-51) */
const TimelineShowSchema = z
    .array(
        z.union([
            z.object({ actor: boundedId() }).strict(),
            z.object({ item: boundedId() }).strict(),
            z.object({ icon: boundedId() }).strict(),
        ]),
    )
    .min(1)
    .max(2);

export const TimelineEntrySchema = z
    .object({
        id: boundedId(),
        title: boundedText(),
        when: boundedText(),
        /** where it happens, what it takes and what it gives, drawn as the labelled lines
         * Where, Needs, Reward before `detail` (design rule 10, MISSIONS-22, sdk 0.5.17) */
        where: boundedText().optional(),
        needsText: boundedText().optional(),
        reward: TimelineRewardSchema.optional(),
        detail: boundedText().optional(),
        /** left out for a list of values only: drawn plain, never hidden (MISSIONS-77) */
        status: z.enum(['done', 'partial', 'now', 'soon', 'later', 'missed']).optional(),
        ask: boundedText().optional(),
        /** who or what it is about, one or two pictures the pack has, drawn beside its time
         * (MISSIONS-51, sdk 0.45.0); only an entry with a time has one */
        shows: TimelineShowSchema.optional(),
        /** where its next part is, as a mission's `pins` (MISSIONS-56, sdk 0.46.0) */
        pins: ViewRowPinsSchema.optional(),
    })
    .superRefine((entry, ctx) => {
        const where = `timeline entry ${entry.id}`;
        for (const message of [
            ...entryFactProblems(where, entry),
            ...rowPinOrderProblems({ where, pins: entry.pins ?? [] }),
        ])
            ctx.addIssue({ code: 'custom', message });
    });
export type TimelineEntry = z.infer<typeof TimelineEntrySchema>;

export const TimelineViewSchema = z.object({
    id: boundedId(),
    title: boundedText(),
    subtitle: boundedText().optional(),
    /** the Missions tab it is drawn in: Main Quests or Side Quests (the default; MISSIONS-33,
     * sdk 0.31.0) */
    group: z.enum(['main', 'side']).optional(),
    entries: z.array(TimelineEntrySchema).max(STATE_LIMITS.timelineEntries),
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
