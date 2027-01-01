import { z } from 'zod';

/*
 * An entry's facts, drawn as labelled lines Where, Needs, Reward wherever an entry opens: a
 * checklist row, an item's details, a Ref entry (ITEMS-32, ITEMS-34, QUEST-07, design rule 10).
 */

/** one step of a reward given in tiers: what reaching `count` gives ("10", "A bigger wallet") */
export const RewardTierSchema = z
    .object({
        count: z.number().int().min(1),
        text: z.string().min(1),
    })
    .strict();
export type RewardTier = z.infer<typeof RewardTierSchema>;

/** what getting it gives beyond the thing itself: a sentence, or tiers drawn one a line, count
 * first, in rising count (sdk 0.5.16) */
export const RewardSchema = z.union([z.string().min(1), z.array(RewardTierSchema).min(1)]);
export type Reward = z.infer<typeof RewardSchema>;
