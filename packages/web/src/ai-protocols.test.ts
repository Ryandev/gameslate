import { describe, expect, it } from 'vitest';
import { settingsForKind } from './ai-settings.js';
import {
    ANTHROPIC_VERSION,
    chatRequest,
    modelsRequest,
    parseAnthropicEvent,
    parseModelList,
    parseOpenAiEvent,
    providerErrorText,
    testRequest,
} from './ai-protocols.js';

const HOST = 'pc.local';
const anthropic = { ...settingsForKind('anthropic', HOST), apiKey: ' sk-ant-k ' };
const ollama = { ...settingsForKind('local', HOST), model: 'llama3' };
const turns = [{ role: 'user' as const, content: 'hi' }];

describe('Anthropic requests', () => {
    it('carry the key as a Bearer token, the current version and the browser opt-in', () => {
        const req = chatRequest(anthropic, { systemPrompt: 's', turns, fast: false });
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
        const req = chatRequest(anthropic, { systemPrompt: 'sys', turns, fast: false });
        expect(req.body).toMatchObject({
            system: [{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }],
            stream: true,
            messages: turns,
        });
        expect(JSON.stringify(req)).not.toContain('Claude Code');
    });

    it('answer short calls on Haiku with a smaller budget, without thinking', () => {
        const fast = chatRequest(anthropic, { systemPrompt: 's', turns, fast: true });
        expect(fast.body).toMatchObject({ model: 'claude-haiku-4-5', max_tokens: 1200 });
        expect(fast.body).not.toHaveProperty('thinking');
        const full = chatRequest(anthropic, { systemPrompt: 's', turns, fast: false });
        expect(full.body).toMatchObject({
            model: 'claude-sonnet-5-5',
            max_tokens: 2048,
            thinking: { type: 'between_tools' },
        });
    });

    it('list models and test with the same headers', () => {
        expect(modelsRequest(anthropic).url).toBe('https://api.anthropic.com/v1/models?limit=100');
        expect(testRequest(anthropic).body).toMatchObject({ max_tokens: 8 });
    });
});

describe('OpenAI-style requests', () => {
    it('put the system prompt first, ask for usage, and set no token cap', () => {
        const req = chatRequest(
            { ...settingsForKind('openrouter', HOST), apiKey: 'k', model: 'x/y' },
            { systemPrompt: 'sys', turns, fast: true },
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
            { systemPrompt: 's', turns, fast: false },
        );
        expect(req.url).toBe('http://pc:11434/v1/chat/completions');
        expect(req.headers).toEqual({ 'content-type': 'application/json' });
        expect(modelsRequest(ollama).url).toBe('http://pc.local:11434/v1/models');
    });

    it('reach Gemini at its OpenAI-compatible address', () => {
        const req = chatRequest(
            { ...settingsForKind('gemini', HOST), apiKey: 'AIza', model: 'gemini-x' },
            { systemPrompt: 's', turns, fast: false },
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
        [{ choices: [{ delta: { role: 'assistant' } }] }, []],
        ['nonsense', []],
    ])('OpenAI-style %j', (payload, expected) =>
        expect(parseOpenAiEvent(payload)).toEqual(expected),
    );
});

describe("providerErrorText: the provider's own words", () => {
    it.each([
        [
            401,
            '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
            'invalid x-api-key',
        ],
        [400, '{"error":{"message":"model not found","code":400}}', 'model not found'],
        [404, '{"error":"model \\"llama\\" not found"}', 'model "llama" not found'],
        [502, '<html>Bad gateway</html>', '<html>Bad gateway</html>'],
        [500, '', 'The AI answered 500 with no message.'],
    ])('%i %s', (status, body, expected) => expect(providerErrorText(status, body)).toBe(expected));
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
