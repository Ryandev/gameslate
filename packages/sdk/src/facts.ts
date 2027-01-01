import type { Reward, RewardTier } from './facts-schema.js';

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
        ...(typeof reward === 'string'
            ? blank(reward)
                ? [`${at}: reward is blank`]
                : []
            : tierProblems(at, reward ?? [])),
    ];
}
