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
const ASSUMED = estimateMix(emptyUsage(DAY), sonnet);

describe('the mix assumed for a model that always thinks (SETTINGS-37, 850)', () => {
    const thinker = { ...sonnet, model: 'claude-sonnet-5-6' };

    it('SETTINGS-37: more of its tokens are output, and the line says why', () => {
        const mix = estimateMix(emptyUsage(DAY), thinker);
        expect(mix.inputShare).toBe(0.7);
        /* 0.7 at $2 and 0.3 at $10, of 200,000 */
        expect(
            limitEstimateLine(
                thinker,
                { period: 'day', limit: 200_000 },
                lookUpPrice(thinker, undefined, DAY),
                mix,
            ),
        ).toBe(
            "About $0.88 a day at claude-sonnet-5-6's prices: an estimate, assuming 7 in 10 tokens are input, as this model thinks before it answers and that is charged as output.",
        );
    });

    it("SETTINGS-39: the device's own replies still say more than the assumption", () => {
        let rec = emptyUsage(DAY);
        for (let i = 0; i < MIN_MIX_REPLIES; i++)
            rec = addReplyUsage(rec, { inputTokens: 80, outputTokens: 20 }, DAY, {
                completed: true,
            });
        expect(estimateMix(rec, thinker).inputShare).toBe(0.8);
    });
});

describe('where a price comes from', () => {
    it('SETTINGS-37: Anthropic, OpenAI and Gemini from the table; never a guess for an unknown model', () => {
        expect(lookUpPrice(sonnet, undefined, DAY)).toEqual({
            kind: 'price',
            price: { inputPerMTok: 2, outputPerMTok: 10 },
        });
        expect(
            lookUpPrice({ ...sonnet, model: 'claude-sonnet-5-5-preview' }, undefined, DAY),
        ).toEqual({ kind: 'unknown' });
        expect(
            lookUpPrice({ kind: 'openai', model: 'gpt-6.2-sol', baseUrl: '' }, undefined, DAY),
        ).toMatchObject({
            kind: 'price',
        });
        expect(
            lookUpPrice({ kind: 'gemini', model: 'gemini-4-neon', baseUrl: '' }, undefined, DAY),
        ).toMatchObject({
            kind: 'price',
        });
    });

    it("SETTINGS-37: OpenRouter from its model list's prices, once the list is there", () => {
        const s = { kind: 'openrouter' as const, model: 'x/y', baseUrl: '' };
        const prices = { 'x/y': { inputPerMTok: 1, outputPerMTok: 4 } };
        expect(lookUpPrice(s, undefined, DAY)).toEqual({ kind: 'pending' });
        expect(lookUpPrice(s, prices, DAY)).toEqual({ kind: 'price', price: prices['x/y'] });
        expect(lookUpPrice({ ...s, model: 'x/z' }, prices, DAY)).toEqual({ kind: 'unknown' });
    });

    it.each(['litellm', 'openai-compatible'] as const)('SETTINGS-37: %s has no price', kind => {
        expect(
            lookUpPrice({ kind, model: 'claude-sonnet-5-5', baseUrl: '' }, undefined, DAY),
        ).toEqual({
            kind: 'unknown',
        });
    });

    it('SETTINGS-34: a local server on the home network costs nothing; elsewhere, no price', () => {
        const local = { kind: 'local' as const, model: 'llama' };
        expect(
            lookUpPrice({ ...local, baseUrl: 'http://192.168.1.9:11434/v1' }, undefined, DAY, ''),
        ).toEqual({ kind: 'no-charge' });
        expect(
            lookUpPrice({ ...local, baseUrl: 'http://llm.example.net/v1' }, undefined, DAY, ''),
        ).toEqual({ kind: 'unknown' });
    });

    it.each([
        ['anthropic', 'claude-sonnet-5-5-20261101', 2],
        ['anthropic', 'claude-sonnet-5-5-latest', 2],
        ['gemini', 'models/gemini-4-neon', 3],
        ['gemini', 'models/gemini-4-neon-latest', 3],
    ] as const)("SETTINGS-37: %s %s is its row's model", (kind, model, input) => {
        expect(lookUpPrice({ kind, model, baseUrl: '' }, undefined, DAY)).toEqual({
            kind: 'price',
            price: expect.objectContaining({ inputPerMTok: input }),
        });
    });

    it.each([
        ['anthropic', 'claude-sonnet-5-5-preview'],
        ['anthropic', 'claude-sonnet-5'],
        ['anthropic', 'claude-sonnet-5-5-2026'],
        ['openai', 'models/gpt-6.2-sol'],
        ['gemini', 'gemini-4-neon-exp'],
    ] as const)('SETTINGS-37: %s %s is never matched to a near model', (kind, model) => {
        expect(lookUpPrice({ kind, model, baseUrl: '' }, undefined, DAY)).toEqual({
            kind: 'unknown',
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
        expect(estimateMix(rec, sonnet)).toEqual(ASSUMED);
        rec = addReplyUsage(rec, { inputTokens: 600, outputTokens: 400 }, DAY);
        expect(estimateMix(rec, sonnet)).toEqual({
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

    it('SETTINGS-37: a free model says so, not "Under $0.01"', () => {
        const free = { kind: 'openrouter' as const, model: 'x/free' };
        const price = { kind: 'price' as const, price: { inputPerMTok: 0, outputPerMTok: 0 } };
        expect(limitEstimateLine(free, { period: 'day', limit: 100_000 }, price, ASSUMED)).toBe(
            "No charge at x/free's prices.",
        );
    });

    it('SETTINGS-37: a dearer fast model sets the estimate, and is not said to cost less', () => {
        const haiku = { ...sonnet, model: 'claude-haiku-5-5' };
        const model = 'claude-haiku-4-5';
        /* a made-up pair: no fast model GameSlate uses is dearer than a current one */
        const line = limitEstimateLine(
            haiku,
            {
                period: 'day',
                limit: 1_000_000,
                fast: { model, lookup: lookUpPrice({ ...haiku, model }, undefined, DAY) },
            },
            lookUpPrice(haiku, undefined, DAY),
            ASSUMED,
        );
        /* 0.9 at $1 and 0.1 at $5 */
        expect(line).toMatch(/^About \$1\.40 a day at claude-haiku-4-5's prices/);
        expect(line).toMatch(/Fast replies use it, and it costs more than claude-haiku-5-5\.$/);
    });

    it('SETTINGS-37: with Fast AI responses on, says fast replies cost less when they do', () => {
        const price = lookUpPrice(sonnet, undefined, DAY);
        const model = 'claude-haiku-5-5';
        const fast = { model, lookup: lookUpPrice({ ...sonnet, model }, undefined, DAY) };
        expect(
            limitEstimateLine(sonnet, { period: 'day', limit: 200_000, fast }, price, ASSUMED),
        ).toMatch(
            /GameSlate's chats mostly are\. Fast replies use claude-haiku-5-5, which costs less\.$/,
        );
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
