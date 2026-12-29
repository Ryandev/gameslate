import { findTablePrice, type ModelPrice } from './ai-prices.js';
import { AI_KIND_INFO, limitExempt, type LlmSettings } from './ai-settings.js';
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

/** The input share to estimate with: this device's own once it has enough replies. */
export function estimateMix(rec: UsageRecord): EstimateMix {
    const total = rec.mixInputTokens + rec.mixOutputTokens;
    if (rec.mixReplies < MIN_MIX_REPLIES || total === 0) {
        return { inputShare: ASSUMED_INPUT_SHARE, words: ASSUMED_WORDS };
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

/** The limit an estimate is for; `fastModel` names the cheaper model fast replies use, when
 * Fast AI responses is on (SETTINGS-37: the estimate prices every token at the chosen model). */
export interface EstimatedLimit {
    period: LimitPeriod;
    limit: number | undefined;
    fastModel?: string;
}

/** The line beside a limit field; null with no limit typed, no charge, or the price loading. */
export function limitEstimateLine(
    s: Pick<LlmSettings, 'kind' | 'model'>,
    { period, limit, fastModel }: EstimatedLimit,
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
            const fast = fastModel ? ` Fast replies use ${fastModel}, which costs less.` : '';
            return `${dollarsAs('About', dollars)} a ${period} at ${model}'s prices: an estimate, ${mix.words}.${fast}`;
        }
    }
}
