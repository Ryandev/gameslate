import { findTablePrice, type ModelPrice } from './ai-prices.js';
import { AI_KIND_INFO, limitExempt, type LlmSettings } from './ai-settings.js';
import { questionTokens, type AskedModel } from './ai-models.js';
import { thinkingTokens } from './ai-thinking.js';
import { dayKey, type LimitPeriod, type UsageRecord } from './llm-usage.js';

/*
 * The dollar estimate beside a usage limit (SETTINGS-37, 39): what the limit would cost if it
 * were all used, at the chosen model's prices. Plainly an estimate. A model with no known price
 * gets none and says so; a price is never guessed from a similar model.
 */

/** Replies this device needs, each reporting input and output, before its own mix is used. */
export const MIN_MIX_REPLIES = 10;
/* GameSlate sends the game's state with each question and asks for short replies, so most of
 * the tokens are input; the words below say this assumption wherever it is used. */
const ASSUMED_INPUT_SHARE = 0.9;
const ASSUMED_WORDS = "assuming 9 in 10 tokens are input, as GameSlate's chats mostly are";
const PER_MILLION = 1_000_000;
const SMALLEST_DOLLARS = 0.01;

export interface EstimateMix {
    inputShare: number;
    /** the mix in words, for the estimate's line */
    words: string;
}

/** For a model that always thinks (SETTINGS-850): a question's own share, in the same tenths. */
function thinkingMix(s: AskedModel): EstimateMix {
    const { input, output } = questionTokens(s);
    const tenths = Math.round((10 * input) / (input + output));
    return {
        inputShare: tenths / 10,
        words: `assuming ${tenths} in 10 tokens are input, as this model thinks before it answers and that is charged as output`,
    };
}

/** The input share to estimate with: this device's own once it has enough replies. */
export function estimateMix(rec: UsageRecord, s: AskedModel): EstimateMix {
    const total = rec.mixInputTokens + rec.mixOutputTokens;
    if (rec.mixReplies < MIN_MIX_REPLIES || total === 0) {
        return thinkingTokens(s.kind, s.model) === 0
            ? { inputShare: ASSUMED_INPUT_SHARE, words: ASSUMED_WORDS }
            : thinkingMix(s);
    }
    const inputShare = rec.mixInputTokens / total;
    return {
        inputShare,
        words: `from this device's replies so far (${Math.round(inputShare * 100)}% input)`,
    };
}

/**
 * Where the model's price stands: known, unknown, not loaded yet (OpenRouter's list), or no
 * charge at all (a local server).
 */
export type PriceLookup =
    | { kind: 'price'; price: ModelPrice }
    | { kind: 'unknown' }
    | { kind: 'pending' }
    | { kind: 'no-charge' };

/** The chosen model's price, from the source its type has (SETTINGS-37). `listPrices` is
 * OpenRouter's model list's, undefined until it has loaded. */
export function lookUpPrice(
    s: Pick<LlmSettings, 'kind' | 'model' | 'baseUrl'>,
    listPrices: Readonly<Record<string, ModelPrice>> | undefined,
    now: Date,
    pageHost?: string,
): PriceLookup {
    const info = AI_KIND_INFO[s.kind];
    if (limitExempt(s, pageHost)) return { kind: 'no-charge' };
    switch (info.prices) {
        case 'none':
            return { kind: 'unknown' };
        case 'table': {
            const price = findTablePrice(s.kind, s.model, dayKey(now));
            return price ? { kind: 'price', price } : { kind: 'unknown' };
        }
        case 'model-list': {
            if (listPrices === undefined) return { kind: 'pending' };
            const price = listPrices[s.model.trim()];
            return price ? { kind: 'price', price } : { kind: 'unknown' };
        }
    }
}

/** An amount after its lead ("About $0.56", "Up to about $0.15"), or that it is under a cent. */
export const dollarsAs = (lead: string, n: number): string => {
    if (n < SMALLEST_DOLLARS) return 'Under $0.01';
    return `${lead} $${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** What `tokens` would cost at `price` with this mix. */
export function estimateDollars(tokens: number, price: ModelPrice, mix: EstimateMix): number {
    const perToken =
        (mix.inputShare * price.inputPerMTok + (1 - mix.inputShare) * price.outputPerMTok) /
        PER_MILLION;
    return tokens * perToken;
}

/** Fast AI responses' own model and its price, while they are on. */
export interface FastReplies {
    model: string;
    lookup: PriceLookup;
}

/** The limit an estimate is for. With Fast AI responses on, every token is priced at the dearer of
 * the two models (SETTINGS-37). */
export interface EstimatedLimit {
    period: LimitPeriod;
    limit: number | undefined;
    fast?: FastReplies;
}

/** The line beside a limit field; null with no limit typed, no charge, or the price loading. */
export function limitEstimateLine(
    s: Pick<LlmSettings, 'kind' | 'model'>,
    { period, limit, fast }: EstimatedLimit,
    lookup: PriceLookup,
    mix: EstimateMix,
): string | null {
    if (limit === undefined) return null;
    const model = s.model.trim();
    switch (lookup.kind) {
        case 'no-charge':
        case 'pending':
            return null;
        case 'unknown':
            return AI_KIND_INFO[s.kind].prices === 'none' || !model
                ? 'No price known for this model, so no estimate in dollars.'
                : `No price known for ${model}, so no estimate in dollars.`;
        case 'price': {
            const dollars = estimateDollars(limit, lookup.price, mix);
            if (dollars === 0) return `No charge at ${model}'s prices.`;
            const estimate = (n: number, at: string) =>
                `${dollarsAs('About', n)} a ${period} at ${at}'s prices: an estimate, ${mix.words}.`;
            if (fast === undefined) return estimate(dollars, model);
            if (fast.lookup.kind !== 'price')
                return `${estimate(dollars, model)} Fast replies use ${fast.model}, whose price isn't known.`;
            const fastDollars = estimateDollars(limit, fast.lookup.price, mix);
            if (fastDollars > dollars)
                return `${estimate(fastDollars, fast.model)} Fast replies use it, and it costs more than ${model}.`;
            const less = fastDollars < dollars ? ', which costs less' : '';
            return `${estimate(dollars, model)} Fast replies use ${fast.model}${less}.`;
        }
    }
}
