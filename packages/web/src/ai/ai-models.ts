import type { ModelPrice, TableKind } from './ai-prices.js';
import { tableModelId } from './ai-prices.js';
import type { AiKind, LlmSettings } from './ai-settings.js';
import { thinkingTokens } from './ai-thinking.js';

/*
 * The two models Settings suggests for each type with a price table (SETTINGS-835), and what a
 * question comes to. A suggestion is offered only while the provider's own list has it. `says` is
 * for words the maintainer approved; a row without one says what it costs, from the price table,
 * and nothing about how good its answers are. ai-models.test.ts fails on one with no price.
 */

export interface SuggestedModel {
    kind: TableKind;
    /** the id its price row has */
    model: string;
    name: string;
    /** the name on a button that already names the other model */
    short: string;
    says?: string;
}

/* for each type the cheaper one first, then the one picked for a device with no model yet */
export const SUGGESTED_MODELS: readonly SuggestedModel[] = [
    {
        kind: 'gemini',
        model: 'gemini-3.5-flash-lite',
        name: 'Gemini 3.5 Flash-Lite',
        short: '3.5 Flash-Lite',
        says: 'Quick. Can get puzzles wrong',
    },
    {
        kind: 'gemini',
        model: 'gemini-3.8-flash',
        name: 'Gemini 3.8 Flash',
        short: '3.8 Flash',
        says: 'Better answers, slower',
    },
    {
        kind: 'anthropic',
        model: 'claude-haiku-5-5',
        name: 'Claude Haiku 5.5',
        short: 'Haiku 5.5',
    },
    {
        kind: 'anthropic',
        model: 'claude-sonnet-5-6',
        name: 'Claude Sonnet 5.6',
        short: 'Sonnet 5.6',
    },
    { kind: 'openai', model: 'gpt-6-luna', name: 'GPT-6 Luna', short: 'GPT-6 Luna' },
    { kind: 'openai', model: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', short: 'GPT-6.1 Terra' },
];

/** The id the provider's list has for this model: its own, or a dated or `-latest` form of it. */
export const listedAs = (kind: AiKind, ids: readonly string[], model: string): string | undefined =>
    ids.find(id => id === model.trim()) ??
    ids.find(id => tableModelId(kind, id) === tableModelId(kind, model));

/** A suggestion the provider's list has, with the id the list gives it. */
export type OfferedModel = SuggestedModel & { id: string };

export function suggestedIn(kind: AiKind, ids: readonly string[]): OfferedModel[] {
    return SUGGESTED_MODELS.filter(m => m.kind === kind).flatMap(m => {
        const id = listedAs(kind, ids, m.model);
        return id === undefined ? [] : [{ ...m, id }];
    });
}

/** The suggestion to use while `model` is busy: another one the list has (SETTINGS-840). */
export const otherSuggested = (
    kind: AiKind,
    ids: readonly string[],
    model: string,
): OfferedModel | undefined =>
    suggestedIn(kind, ids).find(m => m.model !== tableModelId(kind, model));

const suggestionFor = (kind: AiKind, model: string): SuggestedModel | undefined =>
    SUGGESTED_MODELS.find(m => m.kind === kind && m.model === tableModelId(kind, model));

/** A model's name for the player: a suggested one's own, else the id as the provider writes it. */
export const modelName = (kind: AiKind, model: string): string =>
    suggestionFor(kind, model)?.name ?? model.trim();
/** The same for a button that already names another model. */
export const shortName = (kind: AiKind, model: string): string =>
    suggestionFor(kind, model)?.short ?? model.trim();

/** Which model a question goes to. */
export type AskedModel = Pick<LlmSettings, 'kind' | 'model'>;

/**
 * What one Chat question came to, measured in a game of Majora's Mask (December 2026): about 2,900
 * tokens sent and 200 back.
 */
const QUESTION_TOKENS = { input: 2900, output: 200 } as const;

/** The same for a model, with what it thinks first, which is charged as output (SETTINGS-850). */
export const questionTokens = ({ kind, model }: AskedModel) => ({
    input: QUESTION_TOKENS.input,
    output: QUESTION_TOKENS.output + thinkingTokens(kind, model),
});

/** The daily limit, in tokens, that so many questions to a model come to (SETTINGS-836). */
export function tokensForQuestions(questions: number, asked: AskedModel): number {
    const { input, output } = questionTokens(asked);
    return questions * (input + output);
}

const PER_MILLION = 1_000_000;

/** What so many questions to a model cost at its price, in US dollars. */
export function dollarsForQuestions(
    questions: number,
    asked: AskedModel,
    price: ModelPrice,
): number {
    const { input, output } = questionTokens(asked);
    return (questions * (input * price.inputPerMTok + output * price.outputPerMTok)) / PER_MILLION;
}
