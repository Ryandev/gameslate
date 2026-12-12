import { describe, expect, it } from 'vitest';
import { settingsForKind } from './ai-settings.js';
import {
    estimateDollars,
    estimateMix,
    limitEstimateLine,
    lookUpPrice,
    MIN_MIX_REPLIES,
} from './llm-estimate.js';
import { addReplyUsage, emptyUsage } from './llm-usage.js';

const DAY = new Date(2026, 11, 12, 10);
const HOST = 'pc.local';
const sonnet = { ...settingsForKind('anthropic', HOST), model: 'claude-sonnet-5-5' };
const ASSUMED = estimateMix(emptyUsage(DAY));

describe('where a price comes from', () => {
    it('SETTINGS-37: Anthropic, OpenAI and Gemini from the table; never a guess for an unknown model', () => {
        expect(lookUpPrice(sonnet, undefined, DAY)).toEqual({
            kind: 'price',
            price: { inputPerMTok: 2, outputPerMTok: 10 },
        });
        expect(
            lookUpPrice({ ...sonnet, model: 'claude-sonnet-5-5-preview' }, undefined, DAY),
        ).toEqual({ kind: 'unknown' });
        expect(lookUpPrice({ kind: 'openai', model: 'gpt-6.2-sol' }, undefined, DAY)).toMatchObject(
            {
                kind: 'price',
            },
        );
        expect(
            lookUpPrice({ kind: 'gemini', model: 'gemini-4-neon' }, undefined, DAY),
        ).toMatchObject({
            kind: 'price',
        });
    });

    it("SETTINGS-37: OpenRouter from its model list's prices, once the list is there", () => {
        const s = { kind: 'openrouter' as const, model: 'x/y' };
        const prices = { 'x/y': { inputPerMTok: 1, outputPerMTok: 4 } };
        expect(lookUpPrice(s, undefined, DAY)).toEqual({ kind: 'pending' });
        expect(lookUpPrice(s, prices, DAY)).toEqual({ kind: 'price', price: prices['x/y'] });
        expect(lookUpPrice({ ...s, model: 'x/z' }, prices, DAY)).toEqual({ kind: 'unknown' });
    });

    it.each(['litellm', 'openai-compatible'] as const)('SETTINGS-37: %s has no price', kind => {
        expect(lookUpPrice({ kind, model: 'claude-sonnet-5-5' }, undefined, DAY)).toEqual({
            kind: 'unknown',
        });
    });

    it('SETTINGS-34: a local server costs nothing', () => {
        expect(lookUpPrice({ kind: 'local', model: 'llama' }, undefined, DAY)).toEqual({
            kind: 'no-charge',
        });
    });
});

describe('the mix of input and output', () => {
    it('SETTINGS-39: an assumption, said in words, until the device has enough replies', () => {
        expect(ASSUMED).toEqual({
            inputShare: 0.9,
            words: "assuming 9 in 10 tokens are input, as GameSlate's chats mostly are",
        });
        let rec = emptyUsage(DAY);
        for (let n = 1; n < MIN_MIX_REPLIES; n++) {
            rec = addReplyUsage(rec, { inputTokens: 600, outputTokens: 400 }, DAY);
        }
        expect(estimateMix(rec)).toEqual(ASSUMED);
        rec = addReplyUsage(rec, { inputTokens: 600, outputTokens: 400 }, DAY);
        expect(estimateMix(rec)).toEqual({
            inputShare: 0.6,
            words: "from this device's replies so far (60% input)",
        });
    });
});

describe('the estimate beside a limit', () => {
    it("SETTINGS-37: the limit, all used, at the model's prices", () => {
        /* 200,000 tokens: 180,000 in at $2/M plus 20,000 out at $10/M */
        expect(
            estimateDollars(200_000, { inputPerMTok: 2, outputPerMTok: 10 }, ASSUMED),
        ).toBeCloseTo(0.56);
        expect(
            limitEstimateLine(
                sonnet,
                { period: 'day', limit: 200_000 },
                lookUpPrice(sonnet, undefined, DAY),
                ASSUMED,
            ),
        ).toBe(
            "About $0.56 a day at claude-sonnet-5-5's prices: an estimate, assuming 9 in 10 tokens are input, as GameSlate's chats mostly are.",
        );
        expect(
            limitEstimateLine(
                sonnet,
                { period: 'month', limit: 5_000_000 },
                lookUpPrice(sonnet, undefined, DAY),
                ASSUMED,
            ),
        ).toMatch(/^About \$14\.00 a month at claude-sonnet-5-5's prices/);
        expect(
            limitEstimateLine(
                sonnet,
                { period: 'day', limit: 1000 },
                { kind: 'price', price: { inputPerMTok: 0.1, outputPerMTok: 0.5 } },
                ASSUMED,
            ),
        ).toMatch(/^Under \$0\.01 a day at claude-sonnet-5-5's prices/);
    });

    it('SETTINGS-37: no price, no estimate, and it says so', () => {
        const unknown = { ...sonnet, model: 'claude-next' };
        expect(
            limitEstimateLine(
                unknown,
                { period: 'day', limit: 1000 },
                { kind: 'unknown' },
                ASSUMED,
            ),
        ).toBe('No price known for claude-next, so no estimate in dollars.');
        const lite = { kind: 'litellm' as const, model: 'm' };
        expect(
            limitEstimateLine(lite, { period: 'day', limit: 1000 }, { kind: 'unknown' }, ASSUMED),
        ).toBe('No price known for this model, so no estimate in dollars.');
    });

    it('SETTINGS-37: nothing beside an empty field, a free server, or a list still loading', () => {
        const price = lookUpPrice(sonnet, undefined, DAY);
        expect(
            limitEstimateLine(sonnet, { period: 'day', limit: undefined }, price, ASSUMED),
        ).toBeNull();
        expect(
            limitEstimateLine(
                sonnet,
                { period: 'day', limit: 1000 },
                { kind: 'no-charge' },
                ASSUMED,
            ),
        ).toBeNull();
        expect(
            limitEstimateLine(sonnet, { period: 'day', limit: 1000 }, { kind: 'pending' }, ASSUMED),
        ).toBeNull();
    });
});
