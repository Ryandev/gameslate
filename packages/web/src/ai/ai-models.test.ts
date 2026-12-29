import { describe, expect, it } from 'vitest';
import { findTablePrice } from './ai-prices.js';
import { AI_KIND_INFO } from './ai-settings.js';
import {
    dollarsForQuestions,
    listedAs,
    modelName,
    otherSuggested,
    questionTokens,
    SUGGESTED_MODELS,
    suggestedIn,
    tokensForQuestions,
} from './ai-models.js';

describe('the models Settings suggests (SETTINGS-835)', () => {
    it('SETTINGS-835: each has a price row, two for a type, the cheaper first', () => {
        for (const kind of ['gemini', 'anthropic', 'openai'] as const) {
            const costs = SUGGESTED_MODELS.filter(m => m.kind === kind).map(m => {
                const price = findTablePrice(kind, m.model, '2026-12-29');
                return price === null ? null : dollarsForQuestions(1, m, price);
            });
            expect(costs).toHaveLength(2);
            expect(costs).not.toContain(null);
            expect(Number(costs[0])).toBeLessThan(Number(costs[1]));
        }
    });

    it("SETTINGS-835: Anthropic's are its current quick one and the default", () => {
        expect(SUGGESTED_MODELS.filter(m => m.kind === 'anthropic').map(m => m.model)).toEqual([
            'claude-haiku-5-5',
            AI_KIND_INFO.anthropic.defaultModel,
        ]);
        expect(AI_KIND_INFO.anthropic.defaultModel).toBe('claude-sonnet-5-6');
    });

    it('SETTINGS-835: only the words the maintainer approved are said of a model', () => {
        expect(SUGGESTED_MODELS.flatMap(m => (m.says === undefined ? [] : [m.says]))).toEqual([
            'Quick. Can get puzzles wrong',
            'Better answers, slower',
        ]);
    });

    it("SETTINGS-835: takes the list's own id for a dated or prefixed one, never a near name", () => {
        const id = 'claude-haiku-5-5-20261101';
        expect(listedAs('anthropic', [id], 'claude-haiku-5-5')).toBe(id);
        expect(suggestedIn('anthropic', [id, 'claude-sonnet-5']).map(m => m.id)).toEqual([id]);
        expect(suggestedIn('openrouter', ['google/gemini-3.8-flash'])).toEqual([]);
    });

    it('SETTINGS-840: the other suggestion is one the list has, and not the busy one', () => {
        const ids = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
        expect(otherSuggested('gemini', ids, 'gemini-3.8-flash')?.id).toBe('gemini-3.5-flash-lite');
        expect(otherSuggested('gemini', ids, 'gemini-3.5-flash-lite')?.id).toBe('gemini-3.8-flash');
        expect(otherSuggested('gemini', ['gemini-3.8-flash'], 'gemini-3.8-flash')).toBeUndefined();
    });

    it('SETTINGS-840: a model is named as its suggestion is, any other by its id', () => {
        expect(modelName('gemini', 'gemini-3.8-flash')).toBe('Gemini 3.8 Flash');
        expect(modelName('openrouter', ' x/y ')).toBe('x/y');
    });
});

const FLASH = { kind: 'gemini', model: 'gemini-3.8-flash' } as const;

describe('what a question comes to (SETTINGS-836)', () => {
    it('SETTINGS-836: 2,900 tokens sent and 200 back, as measured', () => {
        expect(questionTokens(FLASH)).toEqual({ input: 2900, output: 200 });
        expect(tokensForQuestions(50, FLASH)).toBe(155_000);
    });

    it('SETTINGS-836, SETTINGS-850: a model that always thinks sends back its thinking too, in the limit and the cost', () => {
        const sonnet = { kind: 'anthropic', model: 'claude-sonnet-5-6' } as const;
        expect(questionTokens(sonnet)).toEqual({ input: 2900, output: 1224 });
        expect(tokensForQuestions(50, sonnet)).toBe(206_200);
        const price = { inputPerMTok: 2, outputPerMTok: 10 };
        expect(dollarsForQuestions(100, sonnet, price)).toBeCloseTo(0.58 + 1.224);
    });

    it('SETTINGS-836: priced sent and back apart', () => {
        const price = { inputPerMTok: 1, outputPerMTok: 10 };
        expect(dollarsForQuestions(100, FLASH, price)).toBeCloseTo(0.29 + 0.2);
    });
});
