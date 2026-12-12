import type { ModelPrice } from './ai-protocols.js';
import type { ModelList } from './llm-stream.js';
import { formatCount, usageAsOf, type UsageRecord } from './llm-usage.js';

/*
 * An estimate of what this device's counted tokens cost, from OpenRouter's own prices for the
 * chosen model (SETTINGS-33). Only tokens a reply gave as input and output apart are priced;
 * the rest are left out and said to be, never guessed. Limits stay in tokens: this is not a cap.
 */

export interface UsdEstimate {
    todayUsd: number;
    monthUsd: number;
    /** tokens counted without the input/output split, so not in the estimate */
    leftOutTodayTokens: number;
    leftOutMonthTokens: number;
}

export function estimateUsd(rec: UsageRecord, price: ModelPrice, now: Date): UsdEstimate {
    const cur = usageAsOf(rec, now);
    const cost = (input: number, output: number) =>
        input * price.usdPerInputToken + output * price.usdPerOutputToken;
    return {
        todayUsd: cost(cur.dayInputTokens, cur.dayOutputTokens),
        monthUsd: cost(cur.monthInputTokens, cur.monthOutputTokens),
        leftOutTodayTokens: Math.max(0, cur.dayTokens - cur.dayInputTokens - cur.dayOutputTokens),
        leftOutMonthTokens: Math.max(
            0,
            cur.monthTokens - cur.monthInputTokens - cur.monthOutputTokens,
        ),
    };
}

export type CostView = { kind: 'estimate'; lines: string[] } | { kind: 'none'; reason: string };

/* a cent is the least the estimate claims to know */
const CENT_USD = 0.01;

const amount = (usd: number): string => {
    if (usd === 0) return '$0.00';
    return usd < CENT_USD ? 'under $0.01' : `about $${usd.toFixed(2)}`;
};
const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Settings' cost lines for the chosen model, or why there are none; null while the model list
 * (which holds the prices) is still loading. */
export function costEstimate(
    rec: UsageRecord,
    model: string,
    models: ModelList | null,
    now: Date,
): CostView | null {
    if (!models) return null;
    const none = (why: string): CostView => ({ kind: 'none', reason: `No cost estimate: ${why}.` });
    if (models.kind === 'unlisted') {
        return none(
            `OpenRouter's model list, which holds the prices, didn't load (${models.reason})`,
        );
    }
    const id = model.trim();
    if (!id) return none('no model is chosen');
    if (!models.ids.includes(id)) return none(`${id} isn't in OpenRouter's model list`);
    const price = models.prices.get(id);
    if (!price) return none(`OpenRouter's model list gives no price for ${id}`);
    const e = estimateUsd(rec, price, now);
    const lines = [
        `${capitalised(amount(e.todayUsd))} today, ${amount(e.monthUsd)} this month, estimated from OpenRouter's prices for ${id}.`,
    ];
    if (e.leftOutMonthTokens > 0) {
        lines.push(
            `${formatCount(e.leftOutMonthTokens)} tokens this month aren't in the estimate: they were counted before this device kept input and output apart, or the AI didn't give both.`,
        );
    }
    return { kind: 'estimate', lines };
}
