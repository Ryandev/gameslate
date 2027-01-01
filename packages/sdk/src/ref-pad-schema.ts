import { z } from 'zod';
import { PackConditionSchema } from './condition-schema.js';
import { CatalogueIdSchema as Id } from './catalogue/id.js';
import {
    ROW_ALSO_LENGTH,
    ROW_ALSO_MAX,
    ROW_BUTTONS_MAX,
    ROW_BUTTON_ID_MAX,
    ROW_NEEDS_MAX,
    ROW_SEQUENCE_MAX,
    ROW_SHORT_MAX,
    ROW_WHEN_MAX,
    ROW_WHEN_WORDS,
    isDirectionWord,
    isSequenceWord,
} from './ref-pad.js';

export const RowWhenSchema = z.enum(ROW_WHEN_WORDS);
export type RowWhen = z.infer<typeof RowWhenSchema>;

const ButtonIdsSchema = z
    .array(z.string().min(1).max(ROW_BUTTON_ID_MAX))
    .min(1)
    .max(ROW_BUTTONS_MAX);
const SequenceWordSchema = z.string().refine(isSequenceWord, 'a word the pad draws');
const DirectionWordSchema = z.string().refine(isDirectionWord, 'a direction the pad draws');

/** A Ref entry's row: a label and its detail, and optionally the pad's buttons it is for. */
export const ReferenceRowSchema = z
    .object({
        label: z.string(),
        detail: z.string(),
        /** the pad's button ids you press: any of them does it; a group's id (the N64's `C`)
         * is all its buttons (PADREF-12, PADREF-17, PADREF-27) */
        buttons: ButtonIdsSchema.optional(),
        /** the buttons held meanwhile, never one that is also in `buttons` (PADREF-24) */
        with: ButtonIdsSchema.optional(),
        /** the way the D-pad, in `with` or pressed by itself in `buttons`, is held: `down` on
         * foot, `up` as the wolf. A D-pad without it stays valid (PADREF-53, PADREF-66) */
        withDirection: DirectionWordSchema.optional(),
        /** what the move needs: 1 to 3 words, none twice (PADREF-21, PADREF-23) */
        when: z
            .array(RowWhenSchema)
            .min(1)
            .max(ROW_WHEN_MAX)
            .refine(w => new Set(w).size === w.length, 'a word twice')
            .optional(),
        /** a few words for the line on the pad (PADREF-22, PADREF-26) */
        short: z.string().min(1).max(ROW_SHORT_MAX).optional(),
        /** the items it takes, all of them; another way is another row (PADREF-33) */
        needs: z.array(Id).min(1).max(ROW_NEEDS_MAX).optional(),
        /** held back until this holds, as an entry's (PADREF-34) */
        revealWhen: PackConditionSchema.optional(),
        /** plain needs that aren't collected things, always shown (PADREF-35) */
        also: z.array(z.string().min(1).max(ROW_ALSO_LENGTH)).min(1).max(ROW_ALSO_MAX).optional(),
        /** the motion before the press in `buttons` (PADREF-37) */
        sequence: z.array(SequenceWordSchema).min(1).max(ROW_SEQUENCE_MAX).optional(),
    })
    .strict();
export type ReferenceRow = z.infer<typeof ReferenceRowSchema>;
