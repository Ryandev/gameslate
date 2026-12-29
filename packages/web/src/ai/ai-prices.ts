/*
 * What the fixed-address providers charge for their current main chat models, for the dollar
 * estimate beside a usage limit (SETTINGS-37). Only an estimate's input: what a reply cost is
 * never priced from here (SETTINGS-33 shows OpenRouter's reported cost). OpenRouter's prices come
 * from its own model list instead; LiteLLM, Ollama / LM Studio and Other have none.
 *
 * Read on 2026-12-12 (PRICES_READ), standard tier, US dollars per million tokens, from:
 *   Anthropic      https://platform.claude.com/docs/en/about-claude/pricing
 *   OpenAI         https://developers.openai.com/api/docs/pricing
 *   Google Gemini  https://aistudio.google.com/docs/pricing
 * Opus 5.6 and Sonnet 5.6 were added from Anthropic's page on 2026-12-29; no other row was read again.
 * GameSlate's prompts are short, so a short-prompt price is used where a page has two (OpenAI up
 * to 272K input tokens, Haiku 5.5 up to 100K, Gemini 3.1 Pro up to 200K).
 *
 * To refresh (ai-prices.test.ts fails 180 days after PRICES_READ): open each page, copy the
 * input and output price of each provider's current main chat models, drop retired ones, set
 * PRICES_READ to the day you read them.
 */
import type { AiKind } from './ai-settings.js';

export const PRICES_READ = '2026-12-12';

export interface ModelPrice {
    inputPerMTok: number;
    outputPerMTok: number;
}

export type TableKind = Extract<AiKind, 'anthropic' | 'openai' | 'gemini'>;

export interface PriceRow extends ModelPrice {
    kind: TableKind;
    /** the model id as chat sends it */
    model: string;
    /** the first day (local, YYYY-MM-DD) the page gives this price for */
    from?: string;
    /** the last day the page gives this price for; a row `from` the next day takes over */
    until?: string;
}

export const PRICE_SOURCES: Record<TableKind, string> = {
    anthropic: 'https://platform.claude.com/docs/en/about-claude/pricing',
    openai: 'https://developers.openai.com/api/docs/pricing',
    gemini: 'https://aistudio.google.com/docs/pricing',
};

export const PRICE_TABLE: readonly PriceRow[] = [
    { kind: 'anthropic', model: 'claude-fable-5-2', inputPerMTok: 8, outputPerMTok: 40 },
    { kind: 'anthropic', model: 'claude-opus-5-6', inputPerMTok: 4, outputPerMTok: 20 },
    { kind: 'anthropic', model: 'claude-opus-5-5', inputPerMTok: 4, outputPerMTok: 20 },
    { kind: 'anthropic', model: 'claude-sonnet-5-6', inputPerMTok: 2, outputPerMTok: 10 },
    { kind: 'anthropic', model: 'claude-sonnet-5-5', inputPerMTok: 2, outputPerMTok: 10 },
    { kind: 'anthropic', model: 'claude-haiku-5-5', inputPerMTok: 0.1, outputPerMTok: 0.5 },
    { kind: 'anthropic', model: 'claude-haiku-4-5', inputPerMTok: 1, outputPerMTok: 5 },
    { kind: 'openai', model: 'gpt-6.3-astra', inputPerMTok: 8, outputPerMTok: 40 },
    { kind: 'openai', model: 'gpt-6.2-sol', inputPerMTok: 2, outputPerMTok: 10 },
    { kind: 'openai', model: 'gpt-6.1-terra', inputPerMTok: 1, outputPerMTok: 5 },
    { kind: 'openai', model: 'gpt-6-luna', inputPerMTok: 0.1, outputPerMTok: 0.5 },
    { kind: 'gemini', model: 'gemini-4-carbon', inputPerMTok: 4, outputPerMTok: 20 },
    { kind: 'gemini', model: 'gemini-4-neon', inputPerMTok: 3, outputPerMTok: 15 },
    { kind: 'gemini', model: 'gemini-4-hydrogen', inputPerMTok: 1.5, outputPerMTok: 7.5 },
    /* the page gives this price through 2026-12-31 and the next row's from 2027-01-01 */
    {
        kind: 'gemini',
        model: 'gemini-3.8-flash',
        inputPerMTok: 0.75,
        outputPerMTok: 3.75,
        until: '2026-12-31',
    },
    {
        kind: 'gemini',
        model: 'gemini-3.8-flash',
        inputPerMTok: 1.5,
        outputPerMTok: 7.5,
        from: '2027-01-01',
    },
    { kind: 'gemini', model: 'gemini-3.5-flash-lite', inputPerMTok: 0.3, outputPerMTok: 2.5 },
    { kind: 'gemini', model: 'gemini-3.1-pro-preview', inputPerMTok: 2, outputPerMTok: 12 },
];

/* A dated snapshot (`claude-x-20261101`) or the `-latest` alias is the row's own model; any other
 * suffix is another model, never matched to a near one. */
const ALIAS_SUFFIX = /-(\d{8}|latest)$/;

/** The id a row names for the model chat sends (SETTINGS-37): Gemini's list writes
 * `models/<id>`, and a snapshot or `-latest` alias is its row's model. */
export function tableModelId(kind: AiKind, model: string): string {
    const id = model.trim();
    const bare = kind === 'gemini' ? id.replace(/^models\//, '') : id;
    return bare.replace(ALIAS_SUFFIX, '');
}

/** Whether a row gives its price on `today` (YYYY-MM-DD). */
export const rowCovers = (row: PriceRow, today: string): boolean =>
    (row.from === undefined || today >= row.from) &&
    (row.until === undefined || today <= row.until);

/** The table's price for this model on `today` (YYYY-MM-DD); null when it has none. */
export function findTablePrice(kind: AiKind, model: string, today: string): ModelPrice | null {
    const rows = (id: string) =>
        PRICE_TABLE.find(r => r.kind === kind && r.model === id && rowCovers(r, today));
    const row = rows(model.trim()) ?? rows(tableModelId(kind, model));
    return row ? { inputPerMTok: row.inputPerMTok, outputPerMTok: row.outputPerMTok } : null;
}
