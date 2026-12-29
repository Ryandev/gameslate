import { describe, expect, it } from 'vitest';
import { ANTHROPIC_VERSION, settingsForKind } from './ai-settings.js';
import { emptyUsage } from './llm-usage.js';
import {
    chatRequest,
    modelsRequest,
    parseAnthropicEvent,
    parseEvent,
    parseModelList,
    parseModelPrices,
    parseOpenAiEvent,
    providerErrorText,
    testRequest,
} from './ai-protocols.js';

/* a paid type chats only with a usage limit chosen (SETTINGS-34): these tests have one */
const limited = (...args: Parameters<typeof settingsForKind>) => ({
    ...settingsForKind(...args),
    tokensPerMonth: 1_000_000,
});

const HOST = 'pc.local';
const anthropic = { ...limited('anthropic', HOST), apiKey: ' sk-ant-k ' };
const ollama = { ...limited('local', HOST), model: 'llama3' };
/* nothing used yet: the door's limit check passes (SETTINGS-36) */
const SPEND = { usage: emptyUsage(new Date()), now: new Date() };
const turns = [{ role: 'user' as const, content: 'hi' }];

describe('Anthropic requests', () => {
    it('carry the key as a Bearer token, the current version and the browser opt-in', () => {
        const req = chatRequest(anthropic, { systemPrompt: 's', turns, fast: false, spend: SPEND });
        expect(req.url).toBe('https://api.anthropic.com/v1/messages');
        expect(req.headers).toEqual({
            'content-type': 'application/json',
            authorization: 'Bearer sk-ant-k',
            'anthropic-version': '2026-10-21',
            'anthropic-dangerous-direct-browser-access': 'true',
        });
        expect(ANTHROPIC_VERSION).toBe('2026-10-21');
    });

    it('never say they are Claude Code: the system prompt is ours alone, cached', () => {
        const req = chatRequest(anthropic, {
            systemPrompt: 'sys',
            turns,
            fast: false,
            spend: SPEND,
        });
        expect(req.body).toMatchObject({
            system: [{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }],
            stream: true,
            messages: turns,
        });
        expect(JSON.stringify(req)).not.toContain('Claude Code');
    });

    it('answer short calls on Haiku with a smaller budget, without thinking', () => {
        const fast = chatRequest(anthropic, { systemPrompt: 's', turns, fast: true, spend: SPEND });
        expect(fast.body).toMatchObject({
            model: 'claude-haiku-5-5',
            max_tokens: 1200,
            /* it thinks unless told not to, and thinking counts toward max_tokens */
            thinking: { type: 'disabled' },
        });
        const full = chatRequest(anthropic, {
            systemPrompt: 's',
            turns,
            fast: false,
            spend: SPEND,
        });
        expect(full.body).toMatchObject({
            model: 'claude-sonnet-5-5',
            max_tokens: 2048,
            thinking: { type: 'between_tools' },
        });
    });

    it('list models with the same headers', () => {
        expect(modelsRequest(anthropic)).toEqual({
            method: 'GET',
            url: 'https://api.anthropic.com/v1/models?limit=100',
            headers: chatRequest(anthropic, {
                systemPrompt: 's',
                turns: [],
                fast: false,
                spend: SPEND,
            }).headers,
        });
    });

    it("SETTINGS-16: Test sends what chat sends, streamed with chat's options", () => {
        const chat = chatRequest(anthropic, {
            systemPrompt: 's',
            turns: [],
            fast: false,
            spend: SPEND,
        });
        const test = testRequest(anthropic, SPEND);
        expect(test.url).toBe(chat.url);
        expect(test.headers).toEqual(chat.headers);
        expect(test.body).toMatchObject({ stream: true, max_tokens: 2048, model: anthropic.model });
    });
});

describe('OpenAI-style requests', () => {
    it("SETTINGS-16: Test streams with chat's options, usage included", () => {
        const openai = { ...limited('openai', HOST), apiKey: 'sk-k', model: 'gpt-x' };
        expect(testRequest(openai, SPEND).body).toMatchObject({
            model: 'gpt-x',
            stream: true,
            stream_options: { include_usage: true },
        });
    });

    it('put the system prompt first, ask for usage, and set no token cap', () => {
        const req = chatRequest(
            { ...limited('openrouter', HOST), apiKey: 'k', model: 'x/y' },
            { systemPrompt: 'sys', turns, fast: true, spend: SPEND },
        );
        expect(req.url).toBe('https://openrouter.ai/api/v1/chat/completions');
        expect(req.headers).toEqual({
            'content-type': 'application/json',
            authorization: 'Bearer k',
        });
        expect(req.body).toEqual({
            model: 'x/y',
            stream: true,
            stream_options: { include_usage: true },
            messages: [{ role: 'system', content: 'sys' }, turns[0]],
        });
    });

    it('send no key to a server that takes none, and trim a trailing slash', () => {
        const req = chatRequest(
            { ...ollama, baseUrl: 'http://pc:11434/v1/' },
            { systemPrompt: 's', turns, fast: false, spend: SPEND },
        );
        expect(req.url).toBe('http://pc:11434/v1/chat/completions');
        expect(req.headers).toEqual({ 'content-type': 'application/json' });
        expect(modelsRequest(ollama).url).toBe('http://pc.local:11434/v1/models');
    });

    it('reach Gemini at its OpenAI-compatible address', () => {
        const req = chatRequest(
            { ...limited('gemini', HOST), apiKey: 'AIza', model: 'gemini-x' },
            { systemPrompt: 's', turns, fast: false, spend: SPEND },
        );
        expect(req.url).toBe(
            'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        );
        expect(req.headers.authorization).toBe('Bearer AIza');
    });
});

describe('stream events', () => {
    it.each([
        [{ type: 'content_block_delta', delta: { text: 'Hi' } }, { text: 'Hi' }],
        [{ type: 'content_block_delta', delta: { text: '' } }, null],
        [{ type: 'error', error: { message: 'overloaded' } }, { error: 'overloaded' }],
        [
            {
                type: 'message_start',
                message: {
                    usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 },
                },
            },
            { usage: { inputTokens: 100, outputTokens: 1 } },
        ],
        [{ type: 'message_delta', usage: { output_tokens: 42 } }, { usage: { outputTokens: 42 } }],
        [{ type: 'ping' }, null],
        [{ type: 'message_start', message: { usage: { input_tokens: 'many' } } }, null],
        [{ type: 'message_delta', usage: {} }, null],
    ])('Anthropic %j', (payload, expected) =>
        expect(parseAnthropicEvent(payload)).toEqual(expected),
    );

    it.each([
        [{ choices: [{ delta: { content: 'a' } }] }, [{ text: 'a' }]],
        [
            { choices: [], usage: { prompt_tokens: 5, completion_tokens: 7 } },
            [{ usage: { inputTokens: 5, outputTokens: 7 } }],
        ],
        /* OpenRouter's last chunk keeps a content-free choice beside the usage */
        [
            {
                choices: [{ delta: { content: '' } }],
                usage: { prompt_tokens: 1, completion_tokens: 2 },
            },
            [{ usage: { inputTokens: 1, outputTokens: 2 } }],
        ],
        [{ error: { message: 'no credits' } }, [{ error: 'no credits' }]],
        /* servers that copy the format send error: null on good chunks */
        [{ choices: [{ delta: { content: 'a' } }], error: null }, [{ text: 'a' }]],
        /* a count in an odd shape costs the count, not the text beside it */
        [
            { choices: [{ delta: { content: 'a' } }], usage: { prompt_tokens: 'many' } },
            [{ text: 'a' }],
        ],
        [
            { choices: [{ delta: { content: 'a' } }], usage: { prompt_tokens: 5 } },
            [{ text: 'a' }, { usage: { inputTokens: 5 } }],
        ],
        [{ choices: [{ delta: { role: 'assistant' } }] }, []],
        ['nonsense', []],
    ])('OpenAI-style %j', (payload, expected) =>
        expect(parseOpenAiEvent(payload)).toEqual(expected),
    );
});

describe("OpenRouter's charge for a reply", () => {
    const last = { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.0012 } };
    it('SETTINGS-33: is read, in credits, from a provider that reports it', () => {
        expect(parseOpenAiEvent(last, true)).toEqual([
            { usage: { inputTokens: 5, outputTokens: 2, costCredits: 0.0012 } },
        ]);
    });

    it("SETTINGS-33: is never taken from another server's usage", () => {
        expect(parseOpenAiEvent(last, false)).toEqual([
            { usage: { inputTokens: 5, outputTokens: 2 } },
        ]);
    });

    it('SETTINGS-33: an odd cost costs only the cost, not the count', () => {
        const odd = { choices: [], usage: { prompt_tokens: 5, cost: 'free' } };
        expect(parseOpenAiEvent(odd, true)).toEqual([{ usage: { inputTokens: 5 } }]);
    });

    it('SETTINGS-33: only OpenRouter reports one', () => {
        const or = { ...limited('openrouter', 'pc.local'), apiKey: 'k' };
        const other = { ...limited('openai-compatible', 'pc.local'), apiKey: 'k' };
        expect(parseEvent(or, last)).toEqual([
            { usage: { inputTokens: 5, outputTokens: 2, costCredits: 0.0012 } },
        ]);
        expect(parseEvent(other, last)).toEqual([{ usage: { inputTokens: 5, outputTokens: 2 } }]);
    });
});

describe("providerErrorText: the provider's own words", () => {
    it.each([
        [
            401,
            '{"type":"error","error":{"type":"authentication_error","message":"The key was not accepted."}}',
            'The key was not accepted.',
        ],
        [400, '{"error":{"message":"model not found","code":400}}', 'model not found'],
        [404, '{"error":"model \\"llama\\" not found"}', 'model "llama" not found'],
        [502, '<html>Bad gateway</html>', '<html>Bad gateway</html>'],
        [500, '', 'The AI answered 500 with no message.'],
        /* a long message is cut like a long page */
        [400, JSON.stringify({ error: { message: 'm'.repeat(1000) } }), 'm'.repeat(300)],
    ])('%i %s', (status, body, expected) =>
        expect(providerErrorText(limited('openai', HOST), status, body)).toBe(expected),
    );
});

describe('parseModelPrices', () => {
    it("SETTINGS-37: OpenRouter's dollars per token, per million tokens, by model", () => {
        const list = {
            data: [
                { id: 'a/one', pricing: { prompt: '0.000002', completion: '0.00001' } },
                { id: 'a/free', pricing: { prompt: '0', completion: '0' } },
                { id: 'a/router', pricing: { prompt: '-1', completion: '-1' } },
                { id: 'a/odd', pricing: { prompt: 'n/a', completion: '' } },
                { id: 'a/none' },
                'not a model',
            ],
        };
        const prices = parseModelPrices(list);
        expect(Object.keys(prices)).toEqual(['a/one', 'a/free']);
        expect(prices['a/one']?.inputPerMTok).toBeCloseTo(2);
        expect(prices['a/one']?.outputPerMTok).toBeCloseTo(10);
        expect(prices['a/free']).toEqual({ inputPerMTok: 0, outputPerMTok: 0 });
        expect(parseModelPrices({ nope: true })).toEqual({});
    });
});

describe('parseModelList', () => {
    it('reads ids from either protocol, and nothing from another shape', () => {
        expect(parseModelList({ data: [{ id: 'a', display_name: 'A' }, { id: 'b' }] })).toEqual([
            'a',
            'b',
        ]);
        expect(parseModelList({ models: [] })).toBeNull();
    });
});
