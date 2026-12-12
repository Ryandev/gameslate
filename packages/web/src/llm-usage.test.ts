import { describe, expect, it } from 'vitest';
import {
    addReplyUsage,
    emptyUsage,
    limitMessage,
    limitState,
    limitStateLine,
    shareStatus,
    UsageRecordSchema,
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

describe('the cost the provider reported', () => {
    it("SETTINGS-33: a reply's reported cost adds to today and this month, with its tokens", () => {
        let rec = addReplyUsage(
            emptyUsage(DAY1),
            { inputTokens: 100, outputTokens: 20, costCredits: 0.01 },
            DAY1,
        );
        rec = addReplyUsage(rec, { inputTokens: 10, outputTokens: 5, costCredits: 0.002 }, DAY1);
        expect(rec).toMatchObject({ dayCostedTokens: 135, monthCostedTokens: 135 });
        expect(rec.dayCostCredits).toBeCloseTo(0.012, 12);
        expect(usageAsOf(rec, DAY2)).toMatchObject({ dayCostCredits: 0, dayCostedTokens: 0 });
        expect(usageAsOf(rec, DAY2).monthCostCredits).toBeCloseTo(0.012, 12);
        expect(usageAsOf(rec, NEXT_MONTH)).toMatchObject({ monthCostCredits: 0 });
    });

    it('SETTINGS-33: a reply with no cost is counted, but not costed', () => {
        const rec = addReplyUsage(emptyUsage(DAY1), { inputTokens: 50, outputTokens: 5 }, DAY1);
        expect(rec).toMatchObject({ dayTokens: 55, dayCostCredits: 0, dayCostedTokens: 0 });
    });

    it('SETTINGS-33: a record stored before costs reads with none of its tokens costed', () => {
        const old = {
            day: '2026-12-12',
            dayTokens: 5000,
            month: '2026-12',
            monthTokens: 9000,
            uncountedReplies: 0,
        };
        expect(UsageRecordSchema.parse(old)).toEqual({
            ...old,
            dayCostCredits: 0,
            monthCostCredits: 0,
            dayCostedTokens: 0,
            monthCostedTokens: 0,
            dayEstimatedTokens: 0,
            monthEstimatedTokens: 0,
            mixInputTokens: 0,
            mixOutputTokens: 0,
            mixReplies: 0,
        });
    });
});

describe('each figure said once in Settings', () => {
    const rec = addReplyUsage(emptyUsage(DAY1), { inputTokens: 950, outputTokens: 0 }, DAY1);
    it.each([
        [{ day: false, month: false }, 'This device: 950 tokens today, 950 this month'],
        [{ day: true, month: false }, 'This device: 950 tokens this month'],
        [{ day: false, month: true }, 'This device: 950 tokens today'],
        [{ day: true, month: true }, null],
    ] as const)('SETTINGS-32: with limits %o the line is %s', (limited, line) => {
        expect(usageLine(rec, DAY1, limited)).toBe(line);
    });

    it("SETTINGS-32: with a limit set, uncounted replies aren't repeated in the line", () => {
        const short = addReplyUsage(rec, null, DAY1);
        expect(usageLine(short, DAY1, { day: true, month: false })).toBe(
            'This device: 950 tokens this month',
        );
    });

    it('SETTINGS-32: the near or reached line says the state and what happens, no figures', () => {
        expect(limitStateLine({ status: 'near', period: 'day', used: 900, limit: 1000 })).toBe(
            "Nearly at today's limit on this device.",
        );
        expect(limitStateLine({ status: 'reached', period: 'day', used: 1, limit: 1 })).toBe(
            "Today's limit reached: chat is stopped until tomorrow.",
        );
        expect(limitStateLine({ status: 'reached', period: 'month', used: 1, limit: 1 })).toBe(
            "This month's limit reached: chat is stopped until next month.",
        );
        expect(limitStateLine({ status: 'ok' })).toBeNull();
    });
});

describe('where a figure stands against its limit', () => {
    it.each([
        [0, 1000, 'ok'],
        [899, 1000, 'ok'],
        [900, 1000, 'near'],
        [999, 1000, 'near'],
        [1000, 1000, 'reached'],
        [1500, 1000, 'reached'],
    ] as const)('SETTINGS-32: %d of %d is %s', (used, limit, expected) => {
        expect(shareStatus(used, limit)).toBe(expected);
    });
});

describe("this device's mix of input and output", () => {
    it('SETTINGS-39: kept across days and months from replies that said both', () => {
        let rec = addReplyUsage(emptyUsage(DAY1), { inputTokens: 900, outputTokens: 100 }, DAY1);
        rec = addReplyUsage(rec, { inputTokens: 50 }, DAY1);
        rec = addReplyUsage(rec, null, DAY1);
        expect(rec).toMatchObject({ mixInputTokens: 900, mixOutputTokens: 100, mixReplies: 1 });
        expect(usageAsOf(rec, NEXT_MONTH)).toMatchObject({
            monthTokens: 0,
            mixInputTokens: 900,
            mixOutputTokens: 100,
            mixReplies: 1,
        });
    });
});

describe('a reply the AI gave no size for', () => {
    it('SETTINGS-11: counts toward the limit by its estimate, said to be estimated', () => {
        let rec = addReplyUsage(emptyUsage(DAY1), null, DAY1, {
            completed: true,
            estimatedTokens: 600,
        });
        rec = addReplyUsage(rec, { inputTokens: 0, outputTokens: 0 }, DAY1, {
            completed: false,
            estimatedTokens: 400,
        });
        expect(rec).toMatchObject({
            dayTokens: 1000,
            monthTokens: 1000,
            dayEstimatedTokens: 1000,
            monthEstimatedTokens: 1000,
            uncountedReplies: 0,
        });
        expect(limitState(rec, { tokensPerDay: 1000 }, DAY1)).toMatchObject({ status: 'reached' });
        expect(usageAsOf(rec, DAY2)).toMatchObject({
            dayEstimatedTokens: 0,
            monthEstimatedTokens: 1000,
        });
    });

    it('SETTINGS-11: with no estimate (a free local server) it stays one uncounted reply', () => {
        const rec = addReplyUsage(emptyUsage(DAY1), null, DAY1, { completed: true });
        expect(rec).toMatchObject({ dayTokens: 0, uncountedReplies: 1 });
    });

    it('SETTINGS-39: a reply that did not complete leaves the mix alone', () => {
        const rec = addReplyUsage(emptyUsage(DAY1), { inputTokens: 5000, outputTokens: 1 }, DAY1, {
            completed: false,
        });
        expect(rec).toMatchObject({ dayTokens: 5001, mixReplies: 0, mixInputTokens: 0 });
    });
});
