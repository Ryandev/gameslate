import { z } from 'zod';
import { ConditionSchema, PackConditionSchema } from './condition-schema.js';
import { STATE_LIMITS } from './state/state-limits.js';
import { boundedId } from './state/state-limits-schema.js';
import { MAX_ROW_PINS } from './row-pins.js';

export const RowPinsSchema = z
    .array(
        z
            .object({
                /** absent: for when every one before it reads unmet, so it ends the list */
                when: PackConditionSchema.optional(),
                pinId: z.string().min(1),
                locationId: z.string().min(1),
            })
            .strict(),
    )
    .min(1)
    .max(MAX_ROW_PINS);

/** `RowPinsSchema` with a view's bounds: a pack's views come from its sandboxed code, after its
 * catalogue's names are resolved, so a `when` here holds no `{ ref }`. */
export const ViewRowPinsSchema = z
    .array(
        z
            .object({
                when: ConditionSchema.refine(
                    c => JSON.stringify(c).length <= STATE_LIMITS.textChars,
                    { message: `more than ${STATE_LIMITS.textChars} characters of condition` },
                ).optional(),
                pinId: boundedId().min(1),
                locationId: boundedId().min(1),
            })
            .strict(),
    )
    .min(1)
    .max(MAX_ROW_PINS);

export type RowPin = z.infer<typeof RowPinsSchema>[number];
