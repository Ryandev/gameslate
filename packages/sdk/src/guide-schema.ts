import { z } from 'zod';
import { ActorFiltersSchema } from './catalogue/actor-filters-schema.js';
import { CatalogueIdSchema as Id } from './catalogue/id.js';
import { PackConditionSchema } from './condition-schema.js';
import { RewardSchema } from './facts-schema.js';
import { PadIdSchema } from './pads/index-schema.js';
import { ReferenceRowSchema } from './ref-pad-schema.js';
import { RowPinsSchema } from './row-pins-schema.js';
import { referenceFilterProblems } from './guide.js';

/*
 * The guide half of a catalogue: the Reference (items, secrets, rules, songs) and the
 * Walkthrough (chapters of short steps), each crossed off from the save
 * (docs/reference-and-walkthrough.md). Text is the pack's own words: no game text
 * (.claude/rules/data-licensing.md).
 */

export const ReferenceEntrySchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        badge: z.string().optional(),
        /** a catalogue item: the row shows its icon, and owning it is the row's done state */
        item: Id.optional(),
        /** a picture for an entry that isn't a catalogue item (Gold Skulltulas, Pieces of Heart):
         * an icon id the player's assets build, the kind an item's or counter's `icon` names,
         * drawn where an `item`'s picture is. With `item` too, the item's picture wins (QUEST-08,
         * sdk 0.5.18) */
        icon: z.string().min(1).optional(),
        /** crosses the row off (a secret found); overrides owning `item` */
        done: PackConditionSchema.optional(),
        /** one line always shown; with it, `notes`, `rows` and `needs` open only on tap */
        summary: z.string().optional(),
        /** e.g. ocarina note glyphs: up/down/left/right/a */
        sequence: z.array(z.string()).optional(),
        notes: z.array(z.string()).optional(),
        /** where to get it: the detail's labelled Where line (ITEMS-34, QUEST-07) */
        where: z.string().min(1).optional(),
        /** the words of the item's "Dropped by" line while no enemy can be named: the enemy notes
         * aren't built, can't be read, or none of those that drop it is met yet (QUEST-101, ITEMS-93,
         * sdk 0.47.0) */
        droppedBy: z.string().min(1).max(200).optional(),
        /** what it takes besides the items in `needs`, a sentence: on the Needs line before them
         * ("Bombs, the Boomerang or the Hookshot for some") (sdk 0.5.16) */
        needsText: z.string().min(1).optional(),
        /** what getting it gives beyond the thing itself, a sentence or tiers: the Reward line
         * (ITEMS-35, sdk 0.5.16) */
        reward: RewardSchema.optional(),
        /** what it's for, one use a bullet, under the Where, Needs and Reward lines */
        uses: z.array(z.string().min(1)).min(1).optional(),
        rows: z.array(ReferenceRowSchema).optional(),
        /** the area it lives in, a few words: all a nudge says of a held-back entry, beside its
         * silhouette (REFMAN-13, REFMAN-15) */
        area: z.string().min(1).max(40).optional(),
        /** the pad the rows' `buttons` are on: drawn first, a line to each use (PADREF-12) */
        pad: PadIdSchema.optional(),
        /** items needed first, shown on the Needs line with their icons and owned state */
        needs: z.array(Id).optional(),
        /** the map pin to show (on the map of `locationId`) */
        pinId: z.string().min(1).optional(),
        locationId: z.string().min(1).optional(),
        /** in place of `pinId`, for a thing had in more than one place: the first whose `when`
         * holds is shown, and none when none does (ITEMS-91, sdk 0.46.0) */
        pins: RowPinsSchema.optional(),
        /** a "?" at spoiler level 2 and left out at level 1 until this holds (SPOILERS-06,
         * SPOILERS-11); absent = an entry nobody finds is shown */
        revealWhen: PackConditionSchema.optional(),
        /** the choices of the section's `filters` it belongs to, by filter id (QUEST-60):
         * `{ kind: ['boss'], area: ['a'] }`; checked against the section's own filters */
        filters: z.record(Id, z.array(Id).min(1).max(20)).optional(),
        /** the entry is drawn only while this holds; unmet it is left out, unknown it is drawn
         * (QUEST-40, QUEST-41) */
        when: PackConditionSchema.optional(),
    })
    .strict();
export type ReferenceEntry = z.infer<typeof ReferenceEntrySchema>;

export const ReferenceSectionSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        badge: z.string().optional(),
        defaultOpen: z.boolean().optional(),
        /** a line under the heading: how the section works, what to look for */
        intro: z.string().optional(),
        /** drawn as a grid of its entries' pictures, as a game's quest screen draws them, a tap
         * opening the entry; every entry then names its `item` or its `icon` */
        slots: z
            .object({ columns: z.number().int().min(1).max(12) })
            .strict()
            .optional(),
        /** chips and a search box above the rows, as on the enemy list (QUEST-60) */
        filters: ActorFiltersSchema.optional(),
        /** the whole section is drawn only while this holds (QUEST-40, QUEST-41) */
        when: PackConditionSchema.optional(),
        /** the pad of every entry that names none (PADREF-12) */
        pad: PadIdSchema.optional(),
        entries: z.array(ReferenceEntrySchema).min(1),
    })
    .strict()
    .superRefine((section, ctx) => {
        for (const message of referenceFilterProblems(section.filters, section.entries))
            ctx.addIssue({ code: 'custom', path: ['filters'], message });
        if (!section.slots) return;
        if (section.filters)
            ctx.addIssue({
                code: 'custom',
                path: ['filters'],
                message: 'a slot section keeps every slot in its place, so it takes no filters',
            });
        section.entries.forEach((e, i) => {
            if (e.item === undefined && e.icon === undefined)
                ctx.addIssue({
                    code: 'custom',
                    path: ['entries', i, 'item'],
                    message: `a slot section's entry needs an item or an icon for its picture (${e.id})`,
                });
        });
    });
export type ReferenceSection = z.infer<typeof ReferenceSectionSchema>;

/** What a step is about, drawn in front of its picture (MISSIONS-43): an actor of the pack's
 * actor notes, an item of its catalogue, or one of the pack's own icons (a person who is neither),
 * one kind to an entry. */
export const StepShowSchema = z.union([
    z.object({ actor: Id }).strict(),
    z.object({ item: Id }).strict(),
    z.object({ icon: z.string().min(1) }).strict(),
]);
export type StepShow = z.infer<typeof StepShowSchema>;

export const WalkthroughStepSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        /** what to do, in a sentence or two; shown on tap */
        text: z.string().min(1),
        /** absent: nothing in the save says it's done, so it reads "not tracked" */
        done: PackConditionSchema.optional(),
        needs: z.array(Id).optional(),
        pinId: z.string().min(1).optional(),
        locationId: z.string().min(1).optional(),
        /** its title is safe to show before it's reached once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** who or what it is about, one or two pictures the pack already has (MISSIONS-43, sdk 0.45.0) */
        shows: z.array(StepShowSchema).min(1).max(2).optional(),
        /** which story of the game it belongs to: it is there only while this holds, and not while it
         * can't be read (MISSIONS-67, `walkthroughNow`) */
        when: PackConditionSchema.optional(),
    })
    .strict();
export type WalkthroughStep = z.infer<typeof WalkthroughStepSchema>;

export const WalkthroughChapterSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        locationId: z.string().min(1).optional(),
        /** an errand the player may leave: the next step is taken from another chapter while any
         * has a step to do, and from this one only after (MISSIONS-36, sdk 0.37.0) */
        optional: z.boolean().optional(),
        /** its title is safe to show before it's reached once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        /** which story of the game it belongs to: it is there only while this holds, and not while it
         * can't be read (MISSIONS-67, `walkthroughNow`) */
        when: PackConditionSchema.optional(),
        steps: z.array(WalkthroughStepSchema).min(1),
    })
    .strict();
export type WalkthroughChapter = z.infer<typeof WalkthroughChapterSchema>;

export const WalkthroughSchema = z
    .object({ chapters: z.array(WalkthroughChapterSchema).min(1) })
    .strict();
export type Walkthrough = z.infer<typeof WalkthroughSchema>;
