import { describe, expect, it } from 'vitest';
import { replyCostLines } from './llm-cost.js';
import { addReplyUsage, emptyUsage, UsageRecordSchema } from './llm-usage.js';

const DAY1 = new Date(2026, 11, 12, 10);
const DAY2 = new Date(2026, 11, 13, 10);

describe('the cost OpenRouter reported', () => {
    it("SETTINGS-33: sums today's and this month's reported costs, said as OpenRouter's", () => {
        let rec = addReplyUsage(
            emptyUsage(DAY1),
            { inputTokens: 1000, outputTokens: 100, costCredits: 0.25 },
            DAY1,
        );
        rec = addReplyUsage(rec, { inputTokens: 10, outputTokens: 10, costCredits: 0.12 }, DAY2);
        expect(replyCostLines(rec, DAY2)).toEqual([
            "0.12 credits today, 0.37 credits this month for this device's replies, as OpenRouter reported.",
        ]);
    });

    it('SETTINGS-33: nothing spent reads as 0.00; a fraction of a cent as under 0.01', () => {
        expect(replyCostLines(emptyUsage(DAY1), DAY1)).toEqual([
            "0.00 credits today, 0.00 credits this month for this device's replies, as OpenRouter reported.",
        ]);
        const tiny = addReplyUsage(
            emptyUsage(DAY1),
            { inputTokens: 10, outputTokens: 10, costCredits: 0.0004 },
            DAY1,
        );
        expect(replyCostLines(tiny, DAY1)[0]).toMatch(
            /^Under 0\.01 credits today, under 0\.01 credits this month/,
        );
    });

    /* the lens's case: a week on Anthropic, then OpenRouter: the Claude tokens aren't priced */
    it("SETTINGS-33: another AI's tokens, and an old record's, are left out and said", () => {
        const old = UsageRecordSchema.parse({
            day: '2026-12-12',
            dayTokens: 5000,
            month: '2026-12',
            monthTokens: 9000,
            uncountedReplies: 0,
        });
        let rec = addReplyUsage(old, { inputTokens: 800, outputTokens: 200 }, DAY1);
        rec = addReplyUsage(rec, { inputTokens: 1000, outputTokens: 1000, costCredits: 0.5 }, DAY1);
        expect(replyCostLines(rec, DAY1)).toEqual([
            "0.50 credits today, 0.50 credits this month for this device's replies, as OpenRouter reported.",
            "10,000 tokens this month came without a cost from OpenRouter (another type of AI, or counted before this device kept costs), so they aren't in it.",
        ]);
    });
});
