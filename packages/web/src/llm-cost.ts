import { formatCount, usageAsOf, type UsageRecord } from './llm-usage.js';

/*
 * What this device's replies cost, as OpenRouter charged them (SETTINGS-33): the sum of the
 * cost each reply's usage reported, in credits. Not an estimate and not a cap (limits stay in
 * tokens). Tokens from replies that came with no cost (another type of AI, or counted before
 * the device kept costs) are left out and said to be, never priced by a guess.
 */

/* a hundredth of a credit is the least the line shows */
const SMALLEST_SHOWN = 0.01;

const amount = (credits: number): string => {
    if (credits === 0) return '0.00 credits';
    return credits < SMALLEST_SHOWN ? 'under 0.01 credits' : `${credits.toFixed(2)} credits`;
};
const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Settings' lines for the cost OpenRouter reported for this device's replies. */
export function replyCostLines(rec: UsageRecord, now: Date): string[] {
    const cur = usageAsOf(rec, now);
    const lines = [
        `${capitalised(amount(cur.dayCostCredits))} today, ${amount(cur.monthCostCredits)} this month for this device's replies, as OpenRouter reported.`,
    ];
    const leftOut = Math.max(0, cur.monthTokens - cur.monthCostedTokens);
    if (leftOut > 0) {
        lines.push(
            `${formatCount(leftOut)} tokens this month came without a cost from OpenRouter (another type of AI, or counted before this device kept costs), so they aren't in it.`,
        );
    }
    return lines;
}
