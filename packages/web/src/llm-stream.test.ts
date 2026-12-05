import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    directRequest,
    LlmRateLimitError,
    parseAnthropicEvent,
    parseGeminiEvent,
    parseOpenRouterEvent,
    parseServerErrorBody,
    parseServerEvent,
    ssePayload,
    streamLlmReply,
    streamServerLlmReply,
} from './llm-stream.js';

describe('ssePayload', () => {
    it.each([
        ['data: {"a":1}', { a: 1 }],
        ['  data:{"a":1}  ', { a: 1 }],
        ['data: [DONE]', undefined],
        ['data:', undefined],
        [': keep-alive', undefined],
        ['event: ping', undefined],
        ['data: {not json', undefined],
    ])('%j → %j', (line, expected) => {
        expect(ssePayload(line)).toEqual(expected);
    });
});

describe('parseServerEvent', () => {
    it.each([
        [{ text: 'hi' }, { text: 'hi' }],
        [{ text: '' }, { text: '' }],
        [{ error: 'boom' }, { error: 'boom' }],
        [{ error: '', text: 'x' }, { text: 'x' }],
        [{ text: 3 }, null],
        ['text', null],
        [null, null],
    ])('%j → %j', (payload, expected) => {
        expect(parseServerEvent(payload)).toEqual(expected);
    });
});

describe('parseGeminiEvent', () => {
    it('joins text parts and drops thought parts', () => {
        const payload = {
            candidates: [
                {
                    content: {
                        parts: [
                            { text: 'a' },
                            { text: 'secret', thought: true },
                            { text: 'b' },
                            { image: 1 },
                        ],
                    },
                },
            ],
        };
        expect(parseGeminiEvent(payload)).toEqual({ text: 'ab' });
    });
    it.each([[{}], [{ candidates: [] }], [{ candidates: [{}] }], [{ candidates: 'x' }], [7]])(
        '%j → null',
        payload => {
            expect(parseGeminiEvent(payload)).toBeNull();
        },
    );
});

describe('parseAnthropicEvent', () => {
    it.each([
        [{ type: 'content_block_delta', delta: { text: 'hi' } }, { text: 'hi' }],
        [{ type: 'content_block_delta', delta: { text: '' } }, null],
        [{ type: 'content_block_delta', delta: { partial_json: '{' } }, null],
        [{ type: 'error', error: { message: 'overloaded' } }, { error: 'overloaded' }],
        [{ type: 'error', error: 'odd' }, { error: 'Claude stream error' }],
        [{ type: 'error' }, { error: 'Claude stream error' }],
        [{ type: 'message_start', message: {} }, null],
        [{ type: 'ping' }, null],
    ])('%j → %j', (payload, expected) => {
        expect(parseAnthropicEvent(payload)).toEqual(expected);
    });
});

describe('parseOpenRouterEvent', () => {
    it.each([
        [{ choices: [{ delta: { content: 'hi' } }] }, { text: 'hi' }],
        [{ choices: [{ delta: { role: 'assistant' } }] }, null],
        [{ choices: [] }, null],
        [{}, null],
    ])('%j → %j', (payload, expected) => {
        expect(parseOpenRouterEvent(payload)).toEqual(expected);
    });
});

describe('parseServerErrorBody', () => {
    const quota = { status: 'rate_limited', blockedUntil: 123 };

    it('reads the daemon JSON error', () => {
        expect(parseServerErrorBody(500, JSON.stringify({ error: 'no token' }))).toEqual({
            message: 'no token',
            rateLimited: false,
        });
    });
    it('a 429 status is rate limited even without JSON', () => {
        expect(parseServerErrorBody(429, 'slow down')).toEqual({
            message: 'slow down',
            rateLimited: true,
        });
    });
    it('rateLimited in the body counts, and a valid quota is passed on', () => {
        const body = parseServerErrorBody(
            503,
            JSON.stringify({ error: 'limit', rateLimited: true, quota }),
        );
        expect(body.rateLimited).toBe(true);
        expect(body.quota).toMatchObject(quota);
    });
    it('a malformed quota is dropped rather than trusted', () => {
        expect(
            parseServerErrorBody(500, JSON.stringify({ quota: { status: 'blocked' } })).quota,
        ).toBeUndefined();
    });
    it('non-JSON text is shown truncated', () => {
        expect(parseServerErrorBody(502, 'x'.repeat(500)).message).toHaveLength(240);
    });
});

describe('directRequest', () => {
    const turns = [{ role: 'user' as const, content: 'hello' }];

    it('Gemini maps assistant turns to model and trims the key', () => {
        const req = directRequest({ provider: 'gemini', model: '', apiKey: ' k ' }, false, 'sys', [
            { role: 'assistant', content: 'a' },
            ...turns,
        ]);
        expect(req.url).toContain('/models/gemini-2.5-flash:streamGenerateContent');
        expect(req.headers['x-goog-api-key']).toBe('k');
        expect(req.body).toMatchObject({
            contents: [{ role: 'model' }, { role: 'user', parts: [{ text: 'hello' }] }],
        });
    });
    it('Claude uses Haiku when fast and only asks between_tools thinking of 5.5 Sonnet/Opus', () => {
        const fast = directRequest(
            { provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: 'k' },
            true,
            's',
            turns,
        );
        expect(fast.body).toMatchObject({ model: 'claude-haiku-4-5', max_tokens: 1200 });
        expect(fast.body).not.toHaveProperty('thinking');
        const full = directRequest(
            { provider: 'anthropic', model: '', apiKey: 'k' },
            false,
            's',
            turns,
        );
        expect(full.body).toMatchObject({
            model: 'claude-sonnet-5-5',
            max_tokens: 2048,
            thinking: { type: 'between_tools' },
        });
    });
    it('OpenRouter puts the system prompt first', () => {
        const req = directRequest(
            { provider: 'openrouter', model: '', apiKey: 'k' },
            false,
            'sys',
            turns,
        );
        expect(req.headers.Authorization).toBe('Bearer k');
        expect(req.body).toMatchObject({
            messages: [{ role: 'system', content: 'sys' }, turns[0]],
        });
    });
});

const sseResponse = (chunks: string[], init?: ResponseInit): Response =>
    new Response(
        new ReadableStream({
            start(c) {
                for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
                c.close();
            },
        }),
        init,
    );

describe('streaming', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('joins lines split across chunks, including a last line without a newline', async () => {
        vi.stubGlobal('fetch', () =>
            Promise.resolve(
                sseResponse(['data: {"te', 'xt":"a"}\n\ndata: {"text":"b"}\ndata: {"text":"c"}']),
            ),
        );
        const got: string[] = [];
        await streamServerLlmReply({
            systemPrompt: 's',
            history: [],
            userMessage: 'u',
            onChunk: d => got.push(d),
        });
        expect(got).toEqual(['a', 'b', 'c']);
    });
    it('a streamed error rejects', async () => {
        vi.stubGlobal('fetch', () =>
            Promise.resolve(
                sseResponse(['data: {"type":"error","error":{"message":"overloaded"}}\n']),
            ),
        );
        await expect(
            streamLlmReply({
                settings: { provider: 'anthropic', model: '', apiKey: 'k' },
                systemPrompt: 's',
                history: [],
                userMessage: 'u',
                onChunk: () => {},
            }),
        ).rejects.toThrow('overloaded');
    });
    it('a 429 from the daemon throws LlmRateLimitError and reports the quota', async () => {
        const quota = { status: 'rate_limited' };
        vi.stubGlobal('fetch', () =>
            Promise.resolve(
                new Response(JSON.stringify({ error: 'limit hit', quota }), { status: 429 }),
            ),
        );
        const onQuotaUpdate = vi.fn();
        const p = streamServerLlmReply({
            systemPrompt: 's',
            history: [],
            userMessage: 'u',
            onChunk: () => {},
            onQuotaUpdate,
        });
        await expect(p).rejects.toBeInstanceOf(LlmRateLimitError);
        expect(onQuotaUpdate).toHaveBeenCalledWith(expect.objectContaining(quota));
    });
    it('no key fails before any request', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        await expect(
            streamLlmReply({
                settings: { provider: 'gemini', model: '', apiKey: '  ' },
                systemPrompt: 's',
                history: [],
                userMessage: 'u',
                onChunk: () => {},
            }),
        ).rejects.toThrow('No API key configured.');
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
