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

export interface EntryFacts {
    where?: string | undefined;
    needsText?: string | undefined;
    reward?: Reward | undefined;
}

const blank = (s: string | undefined) => s?.trim() === '';

function tierProblems(at: string, tiers: readonly RewardTier[]): string[] {
    const problems: string[] = [];
    tiers.forEach((t, i) => {
        if (blank(t.text)) problems.push(`${at}: reward at ${t.count} is blank`);
        const prev = tiers[i - 1];
        if (!prev) return;
        if (t.count === prev.count) problems.push(`${at}: reward count ${t.count} is given twice`);
        else if (t.count < prev.count)
            problems.push(`${at}: reward counts don't rise (${t.count} after ${prev.count})`);
    });
    return problems;
}

/** A fact that would be a label with nothing after it, and tiers out of order or repeated. */
export function entryFactProblems(at: string, facts: EntryFacts): string[] {
    const { reward } = facts;
    return [
        ...(['where', 'needsText'] as const)
            .filter(f => blank(facts[f]))
            .map(f => `${at}: ${f} is blank`),
        ...rewardProblems(at, reward),
    ];
}

function rewardProblems(at: string, reward: Reward | undefined): string[] {
    if (typeof reward !== 'string') return tierProblems(at, reward ?? []);
    return blank(reward) ? [`${at}: reward is blank`] : [];
}
