import { describe, expect, it } from 'vitest';
import { costEstimate, estimateUsd } from './llm-cost.js';
import { addReplyUsage, emptyUsage, UsageRecordSchema } from './llm-usage.js';
import type { ModelList } from './llm-stream.js';

const DAY1 = new Date(2026, 11, 12, 10);
const DAY2 = new Date(2026, 11, 13, 10);
const MODEL = 'google/gemini-2.5-flash';
/* $0.30 a million input tokens, $2.50 a million output tokens */
const PRICE = { usdPerInputToken: 0.0000003, usdPerOutputToken: 0.0000025 };
const listed = (prices: Extract<ModelList, { kind: 'listed' }>['prices']): ModelList => ({
    kind: 'listed',
    ids: [MODEL, 'openrouter/auto'],
    prices,
});
const withPrice = listed(new Map([[MODEL, PRICE]]));

describe('the estimated cost', () => {
    it("SETTINGS-33: prices today's and this month's input and output tokens apart", () => {
        let rec = addReplyUsage(
            emptyUsage(DAY1),
            { inputTokens: 1_000_000, outputTokens: 100_000 },
            DAY1,
        );
        rec = addReplyUsage(rec, { inputTokens: 200_000, outputTokens: 0 }, DAY2);
        const e = estimateUsd(rec, PRICE, DAY2);
        expect(e.todayUsd).toBeCloseTo(0.06, 10);
        expect(e.monthUsd).toBeCloseTo(0.3 + 0.25 + 0.06, 10);
        expect(e.leftOutMonthTokens).toBe(0);
    });

    it('SETTINGS-33: says it in plain words, as an estimate from OpenRouter', () => {
        const rec = addReplyUsage(
            emptyUsage(DAY1),
            { inputTokens: 100_000, outputTokens: 36_000 },
            DAY1,
        );
        expect(costEstimate(rec, MODEL, withPrice, DAY1)).toEqual({
            kind: 'estimate',
            lines: [
                `About $0.12 today, about $0.12 this month, estimated from OpenRouter's prices for ${MODEL}.`,
            ],
        });
        expect(costEstimate(emptyUsage(DAY1), MODEL, withPrice, DAY1)).toEqual({
            kind: 'estimate',
            lines: [
                `$0.00 today, $0.00 this month, estimated from OpenRouter's prices for ${MODEL}.`,
            ],
        });
        const tiny = addReplyUsage(emptyUsage(DAY1), { inputTokens: 10, outputTokens: 10 }, DAY1);
        expect(costEstimate(tiny, MODEL, withPrice, DAY1)?.kind === 'estimate').toBe(true);
        expect(JSON.stringify(costEstimate(tiny, MODEL, withPrice, DAY1))).toContain(
            'Under $0.01 today, under $0.01 this month',
        );
    });

    it('SETTINGS-33: tokens of an old record, kept without the split, are left out and said', () => {
        const old = UsageRecordSchema.parse({
            day: '2026-12-12',
            dayTokens: 5000,
            month: '2026-12',
            monthTokens: 9000,
            uncountedReplies: 0,
        });
        const rec = addReplyUsage(old, { inputTokens: 1000, outputTokens: 1000 }, DAY1);
        const e = estimateUsd(rec, PRICE, DAY1);
        expect(e.leftOutTodayTokens).toBe(5000);
        expect(e.leftOutMonthTokens).toBe(9000);
        expect(e.monthUsd).toBeCloseTo(1000 * 0.0000003 + 1000 * 0.0000025, 12);
        const view = costEstimate(rec, MODEL, withPrice, DAY1);
        expect(view?.kind === 'estimate' && view.lines[1]).toBe(
            "9,000 tokens this month aren't in the estimate: they were counted before this device kept input and output apart, or the AI didn't give both.",
        );
    });

    it.each([
        [
            'a model without a price',
            'openrouter/auto',
            withPrice,
            "No cost estimate: OpenRouter's model list gives no price for openrouter/auto.",
        ],
        [
            'a model not in the list',
            'someone/else',
            withPrice,
            "No cost estimate: someone/else isn't in OpenRouter's model list.",
        ],
        ['no model chosen', '', withPrice, 'No cost estimate: no model is chosen.'],
        [
            'a list that failed',
            MODEL,
            { kind: 'unlisted', reason: 'Unauthorized' } satisfies ModelList,
            "No cost estimate: OpenRouter's model list, which holds the prices, didn't load (Unauthorized).",
        ],
    ] as const)('SETTINGS-33: %s gets none, saying why', (_n, model, models, reason) => {
        expect(costEstimate(emptyUsage(DAY1), model, models, DAY1)).toEqual({
            kind: 'none',
            reason,
        });
    });

    it('SETTINGS-33: nothing while the list is still loading', () => {
        expect(costEstimate(emptyUsage(DAY1), MODEL, null, DAY1)).toBeNull();
    });
});
