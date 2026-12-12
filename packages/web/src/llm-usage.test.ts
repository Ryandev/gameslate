import { describe, expect, it } from 'vitest';
import {
    addReplyUsage,
    emptyUsage,
    limitMessage,
    limitState,
    usageAsOf,
    usageLine,
} from './llm-usage.js';

const DAY1 = new Date(2026, 11, 12, 10);
const DAY2 = new Date(2026, 11, 13, 10);
const NEXT_MONTH = new Date(2027, 0, 2, 10);

describe("the device's token count", () => {
    it("SETTINGS-11: adds each reply's input and output tokens to today and this month", () => {
        let rec = emptyUsage(DAY1);
        rec = addReplyUsage(rec, { inputTokens: 100, outputTokens: 20 }, DAY1);
        rec = addReplyUsage(rec, { inputTokens: 10, outputTokens: 5 }, DAY1);
        expect(rec).toMatchObject({ dayTokens: 135, monthTokens: 135, uncountedReplies: 0 });
    });

    it('SETTINGS-11: a new day starts today at zero; a new month starts both', () => {
        const rec = addReplyUsage(emptyUsage(DAY1), { inputTokens: 50 }, DAY1);
        expect(usageAsOf(rec, DAY2)).toMatchObject({ dayTokens: 0, monthTokens: 50 });
        expect(usageAsOf(rec, NEXT_MONTH)).toMatchObject({ dayTokens: 0, monthTokens: 0 });
    });

    it('SETTINGS-11: a reply with no usage is counted as uncounted, not as zero', () => {
        const rec = addReplyUsage(emptyUsage(DAY1), null, DAY1);
        expect(rec).toMatchObject({ dayTokens: 0, uncountedReplies: 1 });
        expect(usageLine(rec, DAY1)).toBe(
            "This device: 0 tokens today, 0 this month (1 reply not counted: the AI didn't say its size)",
        );
    });
});

describe('limits', () => {
    const at = (tokens: number) => addReplyUsage(emptyUsage(DAY1), { inputTokens: tokens }, DAY1);
    it.each([
        ['no limits', at(10_000), {}, { status: 'ok' }],
        ['under', at(800), { tokensPerDay: 1000 }, { status: 'ok' }],
        [
            'near (90%)',
            at(900),
            { tokensPerDay: 1000 },
            { status: 'near', period: 'day', used: 900, limit: 1000 },
        ],
        [
            'reached',
            at(1000),
            { tokensPerDay: 1000 },
            { status: 'reached', period: 'day', used: 1000, limit: 1000 },
        ],
        [
            'the month reached wins over a day near',
            at(950),
            { tokensPerDay: 1000, tokensPerMonth: 900 },
            { status: 'reached', period: 'month', used: 950, limit: 900 },
        ],
    ] as const)('SETTINGS-11: %s', (_n, rec, limits, expected) => {
        expect(limitState(rec, limits, DAY1)).toEqual(expected);
    });

    it('SETTINGS-11: chat warns near a limit and says why it stopped at one', () => {
        expect(limitMessage({ status: 'near', period: 'day', used: 900, limit: 1000 })).toBe(
            "Nearly at today's limit on this device: 900 of 1,000 tokens used.",
        );
        expect(limitMessage({ status: 'reached', period: 'month', used: 1000, limit: 1000 })).toBe(
            "Chat has stopped: this device reached this month's limit (1,000 of 1,000 tokens). It starts again next month, or raise the limit in Settings → Chat AI.",
        );
        expect(limitMessage({ status: 'ok' })).toBeNull();
    });
});
