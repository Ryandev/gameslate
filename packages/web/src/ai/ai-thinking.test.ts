import { describe, expect, it } from 'vitest';
import { DOCUMENTED_MODELS, fakeAnthropic } from '../testing/fakeAnthropic.js';
import { PRICE_TABLE } from './ai-prices.js';
import type { TokenUsage } from './ai-protocols.js';
import { settingsForKind } from './ai-settings.js';
import { THINKING_TOKENS, thinkingTokens } from './ai-thinking.js';
import { streamLlmReply, testConnection } from './llm-stream.js';
import { emptyUsage } from './llm-usage.js';

/* No Anthropic key is there for tests: these ask a fake that refuses what the docs say it does. */

const settingsOf = (model: string) => ({
    ...settingsForKind('anthropic', 'pc.local'),
    apiKey: 'a-made-up-key',
    model,
    tokensPerDay: 1_000_000,
});
const SPEND = { usage: emptyUsage(new Date()), now: new Date() };

async function ask(model: string, fast = false) {
    const { fetchFn, bodies } = fakeAnthropic();
    let text = '';
    let usage: Partial<TokenUsage> = {};
    await streamLlmReply({
        settings: settingsOf(model),
        systemPrompt: 's',
        history: [
            { role: 'user', content: 'Where?' },
            { role: 'assistant', content: 'North.' },
        ],
        userMessage: 'And then?',
        fast,
        spend: SPEND,
        onChunk: d => (text += d),
        onUsage: u => (usage = u),
        fetchFn,
    });
    return { text, usage, body: bodies[0] };
}

describe('Anthropic models that think before they answer (SETTINGS-850)', () => {
    it.each(DOCUMENTED_MODELS)(
        'SETTINGS-850: %s takes the question, and its reply is not cut short by thinking',
        async model => {
            expect((await ask(model)).text).toMatch(/ end$/);
        },
    );

    it.each(DOCUMENTED_MODELS)('SETTINGS-850: %s takes the test question', async model => {
        const { fetchFn } = fakeAnthropic();
        const spend = { ...SPEND, count: () => undefined };
        expect(await testConnection(settingsOf(model), spend, fetchFn)).toEqual({ ok: true });
    });

    it('SETTINGS-850: a model that always thinks is asked for little of it; the others are not asked', async () => {
        const low = { output_config: { effort: 'low' } };
        expect((await ask('claude-sonnet-5-6')).body).toMatchObject(low);
        expect((await ask('claude-opus-5-6')).body).toMatchObject(low);
        expect((await ask('claude-opus-5-5')).body).toMatchObject(low);
        expect((await ask('claude-sonnet-5-5')).body).not.toHaveProperty('output_config');
        expect((await ask('claude-haiku-4-5')).body).not.toHaveProperty('output_config');
    });

    it('SETTINGS-850: a dated or -latest id is asked as its own model', () => {
        expect(thinkingTokens('anthropic', 'claude-sonnet-5-6-20261221')).toBe(THINKING_TOKENS);
        expect(thinkingTokens('anthropic', 'claude-opus-5-6-latest')).toBe(THINKING_TOKENS);
    });

    it('SETTINGS-850, SETTINGS-836: the thinking a question is estimated at is what the reply is charged', async () => {
        for (const { model } of PRICE_TABLE.filter(r => r.kind === 'anthropic')) {
            const { usage } = await ask(model);
            expect([model, thinkingTokens('anthropic', model)]).toEqual([
                model,
                (usage.outputTokens ?? 0) - 2048,
            ]);
        }
        /* a Fast reply never thinks */
        expect((await ask('claude-sonnet-5-6', true)).usage.outputTokens).toBeLessThanOrEqual(1200);
    });

    it('SETTINGS-850: another provider, or a model we know nothing of, is estimated at no thinking', () => {
        expect(thinkingTokens('openrouter', 'claude-sonnet-5-6')).toBe(0);
        expect(thinkingTokens('anthropic', 'claude-next')).toBe(0);
    });
});
