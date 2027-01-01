import { z } from 'zod';
import { CatalogueIdSchema as Id } from './catalogue/id.js';
import { PackConditionSchema } from './condition-schema.js';
import { PadIdSchema } from './pads/index-schema.js';
import {
    MANUAL_CALLOUTS_MAX,
    MANUAL_KINDS,
    MANUAL_SECTIONS_MAX,
    MANUAL_TITLE_MAX,
    apart,
} from './ref-manual.js';

export const ManualKindSchema = z.enum(MANUAL_KINDS);
export type ManualKind = z.infer<typeof ManualKindSchema>;

/** What a section's Totals line counts: only what is found, or "of all" there are (REFMAN-17). */
export const ManualTotalsSchema = z.enum(['found', 'ofAll']);

const IconId = z.string().min(1).max(64);

const Unit = z.number().min(0).max(1);

/** One note on the game's display. Its number is its place in the list and the core draws it at
 * `at` (REFMAN-10): the pack paints no number into the picture. */
export const ManualCalloutSchema = z
    .object({
        label: z.string().min(1).max(40),
        text: z.string().min(1),
        /** where on the picture: [x, y], 0 to 1 from the top left; none is a note that points at
         * nothing, listed under the picture with no number */
        at: z.tuple([Unit, Unit]).optional(),
        icon: IconId.optional(),
    })
    .strict();
export type ManualCallout = z.infer<typeof ManualCalloutSchema>;

const base = {
    /** unique among the manual's sections; the bar's entry and the page's address */
    id: Id,
    /** the bar's label */
    title: z.string().min(1).max(MANUAL_TITLE_MAX),
    /** the section is listed only while this holds (as a Reference section's `when`) */
    when: PackConditionSchema.optional(),
    /** the section is left out until this holds, unless the spoiler level shows everything; unknown
     * counts as unmet, as a title can be a spoiler (REFMAN-46) */
    revealWhen: PackConditionSchema.optional(),
    /** Totals: `found` says "13 found" and never how many there are; `ofAll` says "13 of 28".
     * Absent: `found` (REFMAN-17) */
    totals: ManualTotalsSchema.optional(),
};
/** the Reference section the page's entries come from (REFMAN-06) */
const Ref = Id;

const ManualSectionBase = z.discriminatedUnion('kind', [
    z
        .object({
            ...base,
            kind: z.literal('story'),
            ref: Ref,
            /** a second Reference section: "The story so far", its entries gated by `when` so it
             * grows as the save does (REFMAN-07) */
            soFar: Ref.optional(),
        })
        .strict(),
    z.object({ ...base, kind: z.literal('people'), ref: Ref }).strict(),
    z
        .object({
            ...base,
            kind: z.literal('controls'),
            ref: Ref,
            /** the pad when neither the Reference section nor its entries name one */
            pad: PadIdSchema.optional(),
        })
        .strict(),
    z
        .object({
            ...base,
            kind: z.literal('onScreen'),
            /** the pack's own drawing of the game's display, by asset id (never game art) */
            picture: IconId,
            callouts: z
                .array(ManualCalloutSchema)
                .min(1)
                .max(MANUAL_CALLOUTS_MAX)
                .refine(
                    cs => apart(cs.flatMap(c => (c.at ? [c.at] : []))),
                    'two callouts on one spot',
                ),
        })
        .strict(),
    z.object({ ...base, kind: z.literal('items'), ref: Ref }).strict(),
    z.object({ ...base, kind: z.literal('moves'), ref: Ref }).strict(),
    /** `ref` is the id of `actorNotes.reference`: the enemy grid of #533 */
    z.object({ ...base, kind: z.literal('bestiary'), ref: Ref }).strict(),
    z.object({ ...base, kind: z.literal('obstacles'), ref: Ref }).strict(),
]);
export type ManualSection = z.infer<typeof ManualSectionBase>;
export const ManualSectionSchema = ManualSectionBase;

export const ManualSchema = z
    .object({
        /** the game's logo: an icon id. Checked but no longer drawn: the page's top bar has it (REFMAN-21) */
        logo: IconId.optional(),
        /** in the bar's order (REFMAN-03) */
        sections: z.array(ManualSectionSchema).min(1).max(MANUAL_SECTIONS_MAX),
    })
    .strict();
export type Manual = z.infer<typeof ManualSchema>;
