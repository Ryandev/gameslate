import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_KIND_INFO, settingsForKind, type AiKind, type LlmSettings } from './ai-settings.js';
import { emptyUsage } from './llm-usage.js';
import {
    checkKey,
    fetchProviderUsage,
    liteLlmMeter,
    liteLlmUsageText,
    listModels,
    openRouterMeter,
    openRouterUsageText,
    ssePayload,
    streamLlmReply,
    testConnection,
    type FetchFn,
} from './llm-stream.js';

/* a paid type chats only with a usage limit chosen (SETTINGS-34): these tests have one */
const limited = (...args: Parameters<typeof settingsForKind>) => ({
    ...settingsForKind(...args),
    tokensPerMonth: 1_000_000,
});

/* the URL a fake fetch was called with */
const urlOf = (u: unknown): string =>
    typeof u === 'string' ? u : u instanceof URL ? u.href : u instanceof Request ? u.url : '';

const HOST = 'pc.local';
const anthropic = { ...limited('anthropic', HOST), apiKey: 'k' };
const openrouter = { ...limited('openrouter', HOST), apiKey: 'k', model: 'x/y' };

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

/* nothing used yet: the door's limit check passes (SETTINGS-36) */
const SPEND = { usage: emptyUsage(new Date()), now: new Date(), count: () => undefined };

const fakeFetch = (resp: () => Response | Promise<Response>) =>
    vi.fn<FetchFn>(() => Promise.resolve(resp()));

const ask = (settings: LlmSettings, fetchFn: FetchFn, onChunk: (d: string) => void = () => {}) =>
    streamLlmReply({
        settings,
        systemPrompt: 's',
        history: [],
        userMessage: 'u',
        spend: SPEND,
        onChunk,
        fetchFn,
    });

describe('ssePayload', () => {
    it.each([
        ['data: {"a":1}', { a: 1 }],
        ['  data:{"a":1}  ', { a: 1 }],
        ['data: [DONE]', undefined],
        ['data:', undefined],
        [': keep-alive', undefined],
        ['event: ping', undefined],
    ])('%j → %j', (line, expected) => expect(ssePayload(anthropic, line)).toEqual(expected));

    it("throws on a data line that isn't JSON, saying what came", () => {
        expect(() => ssePayload(anthropic, 'data: {not json')).toThrow(
            "The AI sent a line that isn't JSON: {not json",
        );
    });
});

describe('PAIRING-38: chat from a secure (https) page to a plain-http server', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('Chat, Test, the model list and the usage figures send nothing there and say why, not a network error', async () => {
        vi.stubGlobal('location', { origin: 'https://pc.local:4311' });
        const own = {
            ...limited('litellm', HOST),
            baseUrl: 'http://192.168.1.9:4000/v1',
            apiKey: 'k',
            model: 'm',
        };
        const fetchFn = fakeFetch(() => new Response('{}'));
        const SAYS =
            "This device opens GameSlate securely (https), so it can't reach an AI server at an http:// address. Chat with this server from GameSlate in the PC's own browser.";
        await expect(ask(own, fetchFn)).rejects.toThrow(SAYS);
        expect(await testConnection(own, SPEND, fetchFn)).toEqual({ ok: false, message: SAYS });
        expect(await listModels(own, fetchFn)).toEqual({ kind: 'unlisted', reason: SAYS });
        /* LiteLLM's usage figures come from the server itself (/key/info) */
        expect(await fetchProviderUsage(own, fetchFn)).toEqual({
            kind: 'unavailable',
            reason: SAYS,
        });
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it("the PC's own page, on plain http, sends to the same server", async () => {
        vi.stubGlobal('location', { origin: 'http://localhost:4310' });
        const own = {
            ...limited('litellm', HOST),
            baseUrl: 'http://192.168.1.9:4000/v1',
            apiKey: 'k',
            model: 'm',
        };
        const fetchFn = fakeFetch(() => Response.json({ data: [{ id: 'm' }] }));
        expect(await listModels(own, fetchFn)).toEqual({ kind: 'listed', ids: ['m'] });
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });
});

describe('streamLlmReply', () => {
    it('stops the download when a line goes wrong, and says so', async () => {
        const cancel = vi.fn();
        const body = new ReadableStream({
            start(c) {
                c.enqueue(new TextEncoder().encode('data: <html>\n'));
                /* left open: only a cancel ends it */
            },
            cancel,
        });
        await expect(
            ask(
                openrouter,
                fakeFetch(() => new Response(body)),
            ),
        ).rejects.toThrow("isn't JSON: <html>");
        expect(cancel).toHaveBeenCalled();
    });

    it('hands on the usage as it arrives', async () => {
        const seen: unknown[] = [];
        await streamLlmReply({
            settings: anthropic,
            systemPrompt: 's',
            history: [],
            userMessage: 'u',
            spend: SPEND,
            onChunk: () => {},
            onUsage: u => seen.push(u),
            fetchFn: fakeFetch(() =>
                sseResponse([
                    'data: {"type":"message_start","message":{"usage":{"input_tokens":9}}}\n',
                    'data: {"type":"message_delta","usage":{"output_tokens":2}}\n',
                ]),
            ),
        });
        expect(seen).toEqual([{ inputTokens: 9 }, { inputTokens: 9, outputTokens: 2 }]);
    });

    it('joins lines split across chunks and returns the usage the reply reported', async () => {
        const got: string[] = [];
        const usage = await ask(
            openrouter,
            fakeFetch(() =>
                sseResponse([
                    'data: {"choices":[{"delta":{"con',
                    'tent":"a"}}]}\n\ndata: {"choices":[{"delta":{"content":"b"}}]}\n',
                    'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":4}}\ndata: [DONE]',
                ]),
            ),
            d => got.push(d),
        );
        expect(got).toEqual(['a', 'b']);
        expect(usage).toEqual({ inputTokens: 3, outputTokens: 4 });
    });

    it('merges Anthropic usage from the start and the last delta', async () => {
        const usage = await ask(
            anthropic,
            fakeFetch(() =>
                sseResponse([
                    'data: {"type":"message_start","message":{"usage":{"input_tokens":20,"output_tokens":1}}}\n',
                    'data: {"type":"content_block_delta","delta":{"text":"hi"}}\n',
                    'data: {"type":"message_delta","usage":{"output_tokens":9}}\n',
                ]),
            ),
        );
        expect(usage).toEqual({ inputTokens: 20, outputTokens: 9 });
    });

    it('is null when the provider reports no usage', async () => {
        const usage = await ask(
            openrouter,
            fakeFetch(() => sseResponse(['data: {"choices":[{"delta":{"content":"a"}}]}\n'])),
        );
        expect(usage).toBeNull();
    });

    it("rejects with a streamed error, and with an HTTP error's own words", async () => {
        await expect(
            ask(
                anthropic,
                fakeFetch(() =>
                    sseResponse(['data: {"type":"error","error":{"message":"overloaded"}}\n']),
                ),
            ),
        ).rejects.toThrow('overloaded');
        await expect(
            ask(
                anthropic,
                fakeFetch(
                    () => new Response('{"error":{"message":"invalid key"}}', { status: 401 }),
                ),
            ),
        ).rejects.toThrow('invalid key');
    });

    it('names the address it could not reach', async () => {
        const fetchFn = vi.fn<FetchFn>(() => Promise.reject(new TypeError('Failed to fetch')));
        await expect(ask({ ...limited('local', HOST), model: 'm' }, fetchFn)).rejects.toThrow(
            /Couldn't reach http:\/\/pc\.local:11434 \(Failed to fetch\)/,
        );
    });

    it('CHAT-03, SETTINGS-17: goes straight to the provider; the key never goes to the PC', async () => {
        const fetchFn = fakeFetch(() => sseResponse([]));
        await ask(openrouter, fetchFn);
        await testConnection(openrouter, SPEND, fetchFn);
        await listModels(openrouter, fetchFn);
        await fetchProviderUsage(openrouter, fetchFn);
        const urls = fetchFn.mock.calls.map(([url]) => urlOf(url));
        expect(urls.length).toBe(4);
        for (const url of urls) expect(url.startsWith('https://openrouter.ai/api/v1/')).toBe(true);
    });
});

describe('a request that spends, with no usage limit chosen', () => {
    const unlimited = { ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-api03-k' };

    it('SETTINGS-36: a chat reply is refused before it reaches fetch', async () => {
        const fetchFn = vi.fn<FetchFn>();
        await expect(ask(unlimited, fetchFn)).rejects.toThrow(
            'Set a usage limit in Settings → Chat AI to start chatting.',
        );
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('SETTINGS-36: Test is refused before it reaches fetch, saying why', async () => {
        const fetchFn = vi.fn<FetchFn>();
        expect(await testConnection(unlimited, SPEND, fetchFn)).toEqual({
            ok: false,
            message: 'Set a usage limit in Settings → Chat AI to start chatting.',
        });
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('SETTINGS-36: every type that charges is refused; a local server is not', async () => {
        for (const kind of [
            'openai',
            'gemini',
            'openrouter',
            'litellm',
            'openai-compatible',
        ] as const) {
            const fetchFn = vi.fn<FetchFn>();
            const s = {
                ...settingsForKind(kind, HOST),
                apiKey: 'k',
                baseUrl: 'http://192.168.1.9:4000/v1',
                model: 'm',
            };
            await expect(ask(s, fetchFn)).rejects.toThrow(/Set a usage limit/);
            expect(fetchFn).not.toHaveBeenCalled();
        }
        const fetchFn = fakeFetch(() =>
            sseResponse(['data: {"choices":[{"delta":{"content":"hi"}}]}\n']),
        );
        await ask({ ...settingsForKind('local', HOST), model: 'm' }, fetchFn);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-36: the model list and usage need no limit: they cost nothing', async () => {
        const fetchFn = fakeFetch(() => Response.json({ data: [{ id: 'a' }] }));
        expect(await listModels(unlimited, fetchFn)).toEqual({ kind: 'listed', ids: ['a'] });
    });
});

describe('testConnection', () => {
    const text = 'data: {"type":"content_block_delta","delta":{"text":"OK"}}\n';
    it('SETTINGS-16: "Connected" on a reply, the provider\'s words on a refusal', async () => {
        expect(
            await testConnection(
                anthropic,
                SPEND,
                fakeFetch(() => sseResponse([text])),
            ),
        ).toEqual({
            ok: true,
        });
        expect(
            await testConnection(
                anthropic,
                SPEND,
                fakeFetch(
                    () =>
                        new Response('{"error":{"message":"credit balance is too low"}}', {
                            status: 400,
                        }),
                ),
            ),
        ).toEqual({ ok: false, message: 'credit balance is too low' });
    });

    it('SETTINGS-16: isn\'t "Connected" where chat would fail: an error in the stream, or no text', async () => {
        expect(
            await testConnection(
                anthropic,
                SPEND,
                fakeFetch(() =>
                    sseResponse([
                        text,
                        'data: {"type":"error","error":{"message":"overloaded"}}\n',
                    ]),
                ),
            ),
        ).toEqual({ ok: false, message: 'overloaded' });
        expect(
            await testConnection(
                anthropic,
                SPEND,
                fakeFetch(() => sseResponse([])),
            ),
        ).toEqual({
            ok: false,
            message: 'The AI answered, but its reply had no text.',
        });
    });
});

describe('listModels', () => {
    it("SETTINGS-37: OpenRouter's list brings its prices; another type's list doesn't", async () => {
        const list = {
            data: [{ id: 'x/y', pricing: { prompt: '0.000001', completion: '0.000004' } }],
        };
        const or = await listModels(
            openrouter,
            fakeFetch(() => Response.json(list)),
        );
        expect(or).toMatchObject({ kind: 'listed', ids: ['x/y'] });
        expect(or.kind === 'listed' && or.prices?.['x/y']?.outputPerMTok).toBeCloseTo(4);
        expect(
            await listModels(
                anthropic,
                fakeFetch(() => Response.json(list)),
            ),
        ).toEqual({
            kind: 'listed',
            ids: ['x/y'],
        });
    });

    it("SETTINGS-15: the provider's models, sorted; or why there are none", async () => {
        expect(
            await listModels(
                openrouter,
                fakeFetch(() => Response.json({ data: [{ id: 'b' }, { id: 'a' }] })),
            ),
        ).toEqual({ kind: 'listed', ids: ['a', 'b'], prices: {} });
        expect(
            await listModels(
                openrouter,
                fakeFetch(() => new Response('{"error":"nope"}', { status: 404 })),
            ),
        ).toEqual({ kind: 'unlisted', reason: 'nope' });
    });

    it("SETTINGS-15: Gemini's models by the name chat takes, without 'models/'", async () => {
        const gemini = { ...limited('gemini', HOST), apiKey: 'AIza' };
        const list = { data: [{ id: 'models/gemini-2.5-flash' }, { id: 'models/gemini-2.5-pro' }] };
        expect(
            await listModels(
                gemini,
                fakeFetch(() => Response.json(list)),
            ),
        ).toEqual({
            kind: 'listed',
            ids: ['gemini-2.5-flash', 'gemini-2.5-pro'],
        });
        /* another type's ids are left as they are */
        expect(
            await listModels(
                openrouter,
                fakeFetch(() => Response.json(list)),
            ),
        ).toEqual({
            kind: 'listed',
            ids: ['models/gemini-2.5-flash', 'models/gemini-2.5-pro'],
            prices: {},
        });
    });
});

describe("the provider's figure against its limit", () => {
    it('SETTINGS-32: OpenRouter: the credits used of the limit, from what remains of it', () => {
        expect(
            openRouterMeter({
                data: { usage: 420, usage_monthly: 420, limit: 500, limit_remaining: 406.5 },
            }),
        ).toEqual({
            label: "OpenRouter key's credit limit",
            used: 93.5,
            limit: 500,
            text: 'Credit limit: 93.50 of 500.00 used',
        });
    });

    it.each([
        ['no limit', { data: { usage: 2, limit: null, limit_remaining: null } }],
        ['a limit without what remains', { data: { usage: 2, limit: 10 } }],
        ['another shape', { usage: 2 }],
    ])('SETTINGS-32: OpenRouter with %s has no bar', (_n, json) => {
        expect(openRouterMeter(json)).toBeNull();
    });

    /* a limit of 0 is a key that may spend nothing: a full bar, reached */
    it('SETTINGS-32: a limit or budget of 0 still gives a bar', () => {
        expect(openRouterMeter({ data: { usage: 3, limit: 0, limit_remaining: 0 } })).toEqual({
            label: "OpenRouter key's credit limit",
            used: 0,
            limit: 0,
            text: 'Credit limit: 0.00 of 0.00 used',
        });
        expect(liteLlmMeter({ info: { spend: 0, max_budget: 0 } })).toEqual({
            label: "LiteLLM key's budget",
            used: 0,
            limit: 0,
            text: 'LiteLLM: $0.00 of a $0.00 budget spent',
        });
    });

    it("SETTINGS-32: LiteLLM: the key's spend of its budget; none without a budget", async () => {
        expect(liteLlmMeter({ info: { spend: 9.5, max_budget: 10 } })).toEqual({
            label: "LiteLLM key's budget",
            used: 9.5,
            limit: 10,
            text: 'LiteLLM: $9.50 of a $10.00 budget spent',
        });
        expect(liteLlmMeter({ info: { spend: 9.5, max_budget: null } })).toBeNull();
        const fetchFn = fakeFetch(() => Response.json({ info: { spend: 1, max_budget: 4 } }));
        const lite = { ...limited('litellm', HOST), apiKey: 'sk-v' };
        /* SETTINGS-32: said once: the bar carries the spend and the budget, so no line */
        expect(await fetchProviderUsage(lite, fetchFn)).toMatchObject({
            kind: 'reported',
            text: null,
            meter: { used: 1, limit: 4 },
        });
    });
});

describe("the provider's usage figures", () => {
    it('SETTINGS-11: OpenRouter, from its key endpoint, in credits', () => {
        expect(
            openRouterUsageText({
                data: {
                    usage: 9,
                    usage_daily: 0.5,
                    usage_monthly: 3.25,
                    limit: 10,
                    limit_remaining: 1,
                },
            }),
        ).toBe('OpenRouter: 0.50 credits today, 3.25 this month');
        expect(openRouterUsageText({ data: { usage: 2, limit: null } })).toBe(
            'OpenRouter: 2.00 credits used · no limit on this key',
        );
        /* with no remainder given there's no bar, so the line keeps the limit */
        expect(openRouterUsageText({ data: { usage: 2, limit: 10 } })).toBe(
            'OpenRouter: 2.00 credits used · limit 10.00',
        );
    });

    it('SETTINGS-11: LiteLLM, from its key info, in dollars', async () => {
        expect(liteLlmUsageText({ info: { spend: 1.5, max_budget: 10 } })).toBe(
            'LiteLLM: $1.50 spent of a $10.00 budget',
        );
        const fetchFn = fakeFetch(() => Response.json({ info: { spend: 0, max_budget: null } }));
        const lite = { ...limited('litellm', HOST), apiKey: 'sk-v' };
        expect(await fetchProviderUsage(lite, fetchFn)).toEqual({
            kind: 'reported',
            text: 'LiteLLM: $0.00 spent (no budget on this key)',
            meter: null,
        });
        expect(urlOf(fetchFn.mock.calls[0]?.[0])).toBe('http://pc.local:4000/key/info');
    });

    it("says why the figures are missing, and doesn't ask a type that has none", async () => {
        const refused = fakeFetch(
            () => new Response('{"error":{"message":"Unauthorized"}}', { status: 401 }),
        );
        expect(await fetchProviderUsage(openrouter, refused)).toEqual({
            kind: 'unavailable',
            reason: 'Unauthorized',
            refused: true,
        });
        const none = fakeFetch(() => new Response('{}'));
        expect(await fetchProviderUsage(anthropic, none)).toEqual({ kind: 'device' });
        expect(none).not.toHaveBeenCalled();
    });
});

describe('whether a key is wrong (SETTINGS-842)', () => {
    const at = (kind: AiKind) => ({
        ...settingsForKind(kind, HOST),
        baseUrl: AI_KIND_INFO[kind].editableAddress
            ? `http://${HOST}:9/v1`
            : settingsForKind(kind, HOST).baseUrl,
        apiKey: 'k',
    });
    const saying = (status: number, message: string) =>
        fakeFetch(() => Response.json({ error: { message } }, { status }));

    it.each<[AiKind, number, string, boolean]>([
        ['openai', 400, 'Bad request.', true],
        ['anthropic', 400, 'Bad request.', true],
        ['gemini', 400, 'API key not valid. Please pass a valid API key.', true],
        ['gemini', 400, 'User location is not supported for the API use.', false],
        ['gemini', 401, 'Unauthorized.', true],
        ['litellm', 400, 'Invalid API key format.', false],
        ['openai-compatible', 400, 'Bad request.', false],
        ['litellm', 401, 'No.', true],
        ['openai', 403, 'This key may not list models.', false],
    ])(
        'SETTINGS-842: %s answering %d "%s": refused is %s',
        async (kind, status, words, refused) => {
            expect(await checkKey(at(kind), saying(status, words))).toEqual({
                kind: 'unlisted',
                reason: words,
                ...(refused ? { refused: true } : {}),
            });
        },
    );

    it("SETTINGS-842, SETTINGS-25: another AI's key is refused with nothing sent", async () => {
        const fetchFn = fakeFetch(() => Response.json({ data: [] }));
        const list = await checkKey({ ...at('openai'), apiKey: 'AIzaSyMadeUp' }, fetchFn);
        expect(list).toEqual({
            kind: 'unlisted',
            reason: 'This looks like a Google key: pick Google Gemini above.',
            refused: true,
        });
        expect(fetchFn).not.toHaveBeenCalled();
    });
});

describe('what the test question counts (SETTINGS-11)', () => {
    const counted = async (settings: LlmSettings, resp: () => Response | Promise<Response>) => {
        const count = vi.fn();
        await testConnection(settings, { ...SPEND, count }, fakeFetch(resp));
        return count.mock.calls;
    };
    const TEXT = 'data: {"choices":[{"delta":{"content":"OK"}}]}\n';
    const USAGE = 'data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":1}}\n';

    it('SETTINGS-11: its reported tokens, as any reply', async () => {
        expect(await counted(openrouter, () => sseResponse([TEXT, USAGE]))).toEqual([
            [{ inputTokens: 9, outputTokens: 1 }, expect.objectContaining({ completed: true })],
        ]);
    });

    it('SETTINGS-11: an estimate when none are reported or the connection is lost; nothing when refused', async () => {
        const estimated = (completed: boolean) => [
            [null, { completed, estimatedTokens: expect.any(Number) }],
        ];
        expect(await counted(openrouter, () => sseResponse([TEXT]))).toEqual(estimated(true));
        const lost = () => Promise.reject(new TypeError('Failed to fetch'));
        expect(await counted(openrouter, lost)).toEqual(estimated(false));
        expect(await counted(openrouter, () => new Response('', { status: 429 }))).toEqual([]);
    });
});

/* SETTINGS-28: a provider that echoes the key back never gets it shown */
describe('the key in a failure', () => {
    /* the cut of a long message must not leave half a key, which no longer looks like one */
    const LONG_KEY = 'made-up-key-0123456789-abcdefghij';
    const own = { ...limited('openai-compatible', HOST), apiKey: LONG_KEY, model: 'm' };
    const server = { ...own, baseUrl: `http://${HOST}:9/v1` };

    it.each([
        ['its message', JSON.stringify({ error: { message: `${'x'.repeat(290)}${LONG_KEY}` } })],
        ['a plain page', `${'x'.repeat(290)}${LONG_KEY}`],
    ])('SETTINGS-28: a key cut in two at the end of %s does not show', async (_where, body) => {
        const failing = fakeFetch(() => new Response(body, { status: 500 }));
        const list = await listModels(server, failing);
        expect(JSON.stringify(list)).toContain('xxx');
        expect(JSON.stringify(list)).not.toContain('made-up');
        const failed: unknown = await ask(server, failing).catch((e: unknown) => e);
        expect(String(failed)).toContain('xxx');
        expect(String(failed)).not.toContain('made-up');
    });

    it("SETTINGS-28: nor one cut in two in a stream's bad line", async () => {
        const line = `data: ${'x'.repeat(70)}${LONG_KEY}\n`;
        const failed: unknown = await ask(
            server,
            fakeFetch(() => sseResponse([line])),
        ).catch((e: unknown) => e);
        expect(String(failed)).toContain("isn't JSON: xxx");
        expect(String(failed)).not.toContain('made-up');
    });

    const echoed = () =>
        new Response(JSON.stringify({ error: { message: 'Invalid key: k-echo-123456' } }), {
            status: 401,
        });
    const s = { ...openrouter, apiKey: 'k-echo-123456' };

    it('SETTINGS-28: is hidden in Test, the model list, usage and a chat reply', async () => {
        const test = await testConnection(s, SPEND, fakeFetch(echoed));
        expect(test).toEqual({ ok: false, message: 'Invalid key: [key hidden]' });
        const list = await listModels(s, fakeFetch(echoed));
        expect(list).toEqual({
            kind: 'unlisted',
            reason: 'Invalid key: [key hidden]',
            refused: true,
        });
        const usage = await fetchProviderUsage(s, fakeFetch(echoed));
        expect(usage).toEqual({
            kind: 'unavailable',
            reason: 'Invalid key: [key hidden]',
            refused: true,
        });
        await expect(ask(s, fakeFetch(echoed))).rejects.toThrow('Invalid key: [key hidden]');
    });

    it('SETTINGS-25: no request carrying the key follows a redirect', async () => {
        const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(new Response('{}')));
        await ask(anthropic, fetchFn).catch(() => {});
        await testConnection(openrouter, SPEND, fetchFn).catch(() => {});
        await listModels(openrouter, fetchFn).catch(() => {});
        await fetchProviderUsage(openrouter, fetchFn).catch(() => {});
        expect(fetchFn.mock.calls.length).toBeGreaterThanOrEqual(4);
        for (const [, init] of fetchFn.mock.calls) expect(init?.redirect).toBe('error');
    });

    it('SETTINGS-25: a request the key may not go with is refused before any fetch', async () => {
        const fetchFn = fakeFetch(() => sseResponse([]));
        const tampered = {
            ...limited('openai', HOST),
            apiKey: 'k',
            baseUrl: 'https://evil.example/v1',
            model: 'm',
        };
        await expect(ask(tampered, fetchFn)).rejects.toThrow(
            /only goes to https:\/\/api\.openai\.com/,
        );
        expect(fetchFn).not.toHaveBeenCalled();
    });
});
