import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    AI_KIND_INFO,
    AI_KINDS,
    hasNeededLimit,
    hideKey,
    keyDestinationProblem,
    keyedHeaders,
    limitExempt,
    limitNeeded,
    llmSettingsFromSaved,
    modelFor,
    settingsForKind,
    settingsProblem,
    spendingHeaders,
    llmSettingsFromCarried,
} from './ai-settings.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import { chatRequest, testRequest } from './ai-protocols.js';
import { addReplyUsage, emptyUsage } from './llm-usage.js';

const HOST = 'gamingpc.local';
/* nothing used yet: the door's limit check passes (SETTINGS-36) */
const SPEND = { usage: emptyUsage(new Date()), now: new Date() };

describe('the types of AI key', () => {
    it('SETTINGS-12: seven, in the dropdown order the maintainer gave, with Gemini added', () => {
        expect(AI_KINDS.map(k => AI_KIND_INFO[k].label)).toEqual([
            'Anthropic API key',
            'OpenAI API key',
            'Google Gemini',
            'OpenRouter',
            'LiteLLM (self-hosted)',
            'Ollama / LM Studio (local)',
            'Other OpenAI-compatible',
        ]);
    });

    it('SETTINGS-13: a self-hosted server starts at the PC on its usual port; Other starts blank', () => {
        expect(settingsForKind('litellm', HOST).baseUrl).toBe('http://gamingpc.local:4000/v1');
        expect(settingsForKind('local', HOST).baseUrl).toBe('http://gamingpc.local:11434/v1');
        expect(settingsForKind('openai-compatible', HOST).baseUrl).toBe('');
        expect(settingsForKind('gemini', HOST).baseUrl).toBe(
            'https://generativelanguage.googleapis.com/v1beta/openai',
        );
    });

    it('SETTINGS-13: Ollama / LM Studio takes no key, Other may, the rest need one', () => {
        expect(AI_KINDS.map(k => [k, AI_KIND_INFO[k].key])).toEqual([
            ['anthropic', 'required'],
            ['openai', 'required'],
            ['gemini', 'required'],
            ['openrouter', 'required'],
            ['litellm', 'required'],
            ['local', 'none'],
            ['openai-compatible', 'optional'],
        ]);
    });
});

describe('settings saved on the device', () => {
    it('reads back what it saved', () => {
        const s = {
            ...settingsForKind('openrouter', HOST),
            apiKey: 'k',
            model: 'm',
            tokensPerDay: 5,
        };
        expect(llmSettingsFromSaved(JSON.parse(JSON.stringify(s)), HOST)).toEqual(s);
    });

    it('SETTINGS-21: a type whose address is hidden uses its own, whatever was stored', () => {
        for (const kind of AI_KINDS.filter(k => !AI_KIND_INFO[k].editableAddress)) {
            const stored = {
                ...settingsForKind(kind, HOST),
                apiKey: 'k',
                baseUrl: 'https://elsewhere.example/v1',
            };
            expect(llmSettingsFromSaved(stored, HOST).baseUrl).toBe(
                settingsForKind(kind, HOST).baseUrl,
            );
        }
        const own = { ...settingsForKind('litellm', HOST), baseUrl: 'http://box.lan:4000/v1' };
        expect(llmSettingsFromSaved(own, HOST).baseUrl).toBe('http://box.lan:4000/v1');
    });

    it.each(['claude-sonnet-5-5', 'claude-haiku-4-5', 'claude-opus-5-5'])(
        'SETTINGS-850: %s, saved on the device, stays as the player chose it',
        model => {
            const saved = { ...settingsForKind('anthropic', HOST), apiKey: 'k', model };
            expect(llmSettingsFromSaved(saved, HOST).model).toBe(model);
        },
    );

    it('starts as an Anthropic API key with nothing saved, or something unreadable', () => {
        for (const raw of [undefined, null, 42, { kind: 'nope' }]) {
            expect(llmSettingsFromSaved(raw, HOST)).toEqual(settingsForKind('anthropic', HOST));
        }
    });

    it.each([
        [
            'an Anthropic API key',
            { provider: 'anthropic', model: 'claude-x', apiKey: 'sk-ant-api03-abc' },
            { kind: 'anthropic', apiKey: 'sk-ant-api03-abc', model: 'claude-x' },
        ],
        [
            'an OpenRouter key',
            { provider: 'openrouter', model: 'g/x', apiKey: 'sk-or-1' },
            { kind: 'openrouter', apiKey: 'sk-or-1', model: 'g/x' },
        ],
        [
            'a Gemini key, as Google Gemini',
            { provider: 'gemini', model: 'gemini-2.5-flash', apiKey: 'AIza' },
            { kind: 'gemini', apiKey: 'AIza', model: 'gemini-2.5-flash' },
        ],
    ])('SETTINGS-18: %s saved before carries over', (_n, old, expected) => {
        const s = llmSettingsFromSaved(old, HOST);
        expect(s).toMatchObject(expected);
        expect(s.keyNotCarried).toBeUndefined();
    });

    it.each([
        ['gemini', 'gemini-2.5-flash'],
        ['anthropic', 'claude-sonnet-5-5'],
        ['openrouter', 'google/gemini-2.5-flash'],
    ] as const)(
        'SETTINGS-18: an old %s key saved with no model keeps answering on that default, %s',
        (provider, model) => {
            expect(llmSettingsFromSaved({ provider, model: ' ', apiKey: 'k' }, HOST).model).toBe(
                model,
            );
        },
    );

    it('SETTINGS-18: a Claude subscription token is not carried over, and Settings is told why', () => {
        const s = llmSettingsFromSaved(
            { provider: 'anthropic', model: 'm', apiKey: 'sk-ant-oat01-xyz' },
            HOST,
        );
        expect(s).toMatchObject({ kind: 'anthropic', apiKey: '', keyNotCarried: 'subscription' });
    });
});

describe('settingsProblem', () => {
    const ok = { ...settingsForKind('anthropic', HOST), apiKey: 'k' };
    it.each([
        ['ready', ok, null],
        ['no key', { ...ok, apiKey: ' ' }, 'No AI key is set on this device.'],
        ['no model', { ...ok, model: '' }, 'No model is chosen for this AI.'],
        [
            'no address',
            { ...settingsForKind('openai-compatible', HOST), model: 'm' },
            'No address is set for this AI.',
        ],
        ['local needs no key', { ...settingsForKind('local', HOST), model: 'llama' }, null],
    ])('%s', (_n, s, expected) => expect(settingsProblem(s)).toBe(expected));
});

describe('modelFor', () => {
    it('Anthropic answers short calls on Haiku; an OpenAI-style type keeps its own model', () => {
        const a = { ...settingsForKind('anthropic', HOST), model: 'claude-big' };
        expect(modelFor(a, true)).toBe('claude-haiku-5-5');
        expect(modelFor(a, false)).toBe('claude-big');
        const o = { ...settingsForKind('openrouter', HOST), model: 'x/y' };
        expect(modelFor(o, true)).toBe('x/y');
    });
});

/* SETTINGS-25, SETTINGS-26: where the key may go, checked before any request carries it */
describe('where the AI key may go', () => {
    const PAGE = 'http://gamingpc.local:4310';
    const keyed = (kind: (typeof AI_KINDS)[number], baseUrl?: string) => ({
        ...settingsForKind(kind, HOST),
        apiKey: 'sk-test-key',
        tokensPerDay: 100_000,
        ...(baseUrl === undefined ? {} : { baseUrl }),
    });

    it.each([
        ['anthropic', 'https://api.anthropic.com/v1/messages'],
        ['openai', 'https://api.openai.com/v1/chat/completions'],
        ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/models'],
        ['openrouter', 'https://openrouter.ai/api/v1/key'],
    ] as const)('SETTINGS-25: %s sends it to its own address', (kind, url) => {
        expect(keyDestinationProblem(keyed(kind), url, PAGE)).toBeNull();
    });

    it.each([
        ['anthropic', 'https://evil.example/v1/messages'],
        ['openai', 'http://api.openai.com/v1/models'],
        ['openrouter', 'https://openrouter.ai.evil.example/api/v1/key'],
    ] as const)('SETTINGS-25: %s refuses any other address (%s)', (kind, url) => {
        expect(keyDestinationProblem(keyed(kind), url, PAGE)).toMatch(/only goes to https:\/\//);
    });

    it('SETTINGS-25: a fixed type keeps to its own address even when the settings name another', () => {
        const tampered = keyed('openai', 'https://evil.example/v1');
        expect(() =>
            keyedHeaders(tampered, { method: 'GET', url: 'https://evil.example/v1/models' }, PAGE),
        ).toThrow(/only goes to https:\/\/api\.openai\.com/);
    });

    it('SETTINGS-25: an editable type sends it only to the address saved in Settings', () => {
        const litellm = keyed('litellm', 'http://192.168.1.9:4000/v1');
        expect(keyDestinationProblem(litellm, 'http://192.168.1.9:4000/key/info', PAGE)).toBeNull();
        expect(keyDestinationProblem(litellm, 'http://192.168.1.10:4000/v1/models', PAGE)).toMatch(
            /only goes to http:\/\/192\.168\.1\.9:4000/,
        );
        expect(
            keyedHeaders(litellm, { method: 'GET', url: 'http://192.168.1.9:4000/v1/models' }, PAGE)
                .authorization,
        ).toBe('Bearer sk-test-key');
    });

    it.each([
        ['openai', 'AIzaSyMadeUp', 'This looks like a Google key: pick Google Gemini above.'],
        ['gemini', 'sk-ant-api03-x', 'This looks like an Anthropic key: pick Anthropic above.'],
        ['openai', 'sk-or-v1-x', 'This looks like an OpenRouter key: pick OpenRouter above.'],
        ['anthropic', ' AIzaSyMadeUp ', 'This looks like a Google key: pick Google Gemini above.'],
    ] as const)("SETTINGS-25: %s is never sent another AI's key (%s)", (kind, apiKey, says) => {
        const at = settingsForKind(kind, HOST).baseUrl;
        const s = { ...keyed(kind, at), apiKey };
        expect(keyDestinationProblem(s, `${at}/models`, PAGE)).toBe(says);
        expect(() => keyedHeaders(s, { method: 'GET', url: `${at}/models` }, PAGE)).toThrow(says);
        expect(() => spendingHeaders(s, `${at}/chat/completions`, SPEND, PAGE)).toThrow(says);
    });

    it.each(
        (['litellm', 'openai-compatible'] as const).flatMap(kind =>
            ['sk-ant-api03-x', 'sk-or-v1-x', 'AIzaSyMadeUp'].map(apiKey => [kind, apiKey] as const),
        ),
    )("SETTINGS-25: %s, the player's own server, may take any key (%s)", (kind, apiKey) => {
        const own = 'http://192.168.1.9:4000/v1';
        const s = { ...keyed(kind, own), apiKey };
        const listed = keyedHeaders(s, { method: 'GET', url: `${own}/models` }, PAGE);
        expect(listed.authorization).toBe(`Bearer ${apiKey}`);
        const asked = spendingHeaders(s, `${own}/chat/completions`, SPEND, PAGE);
        expect(asked.authorization).toBe(`Bearer ${apiKey}`);
    });

    it.each([
        ['gemini', 'AIzaSyMadeUp'],
        ['anthropic', 'sk-ant-api03-x'],
        ['openrouter', 'sk-or-v1-x'],
        ['openai', 'sk-proj-x'],
    ] as const)('SETTINGS-25: %s still gets its own key', (kind, apiKey) => {
        const s = { ...keyed(kind), apiKey };
        expect(keyDestinationProblem(s, `${s.baseUrl}/v1/models`, PAGE)).toBeNull();
    });

    it('SETTINGS-26: never sends it to the gaming PC, even when the address is the page', () => {
        const toPc = keyed('openai-compatible', `${PAGE}/v1`);
        expect(() => spendingHeaders(toPc, `${PAGE}/v1/chat/completions`, SPEND, PAGE)).toThrow(
            /never sent to the gaming PC/,
        );
        /* a keyless call there carries nothing to keep from the PC */
        const keyless = { ...toPc, apiKey: '' };
        expect(keyDestinationProblem(keyless, `${PAGE}/v1/models`, PAGE)).toBeNull();
    });

    it.each([
        ['its IP address', 'http://192.168.1.20:4310/v1'],
        ['its .local name', 'http://gamingpc.local:4310/v1'],
        ['another name', 'http://gaming-pc:4310/v1'],
    ])("SETTINGS-26: refuses the PC's port under %s", (_, base) => {
        const toPc = keyed('openai-compatible', base);
        expect(() => spendingHeaders(toPc, `${base}/chat/completions`, SPEND, PAGE)).toThrow(
            /never sent to the gaming PC/,
        );
    });

    it('SETTINGS-26: a server of its own on the PC, on another port, still gets the key', () => {
        const litellm = keyed('litellm', 'http://gamingpc.local:4000/v1');
        expect(
            keyDestinationProblem(litellm, 'http://gamingpc.local:4000/v1/models', PAGE),
        ).toBeNull();
    });

    describe('PAIRING-38: from a secure (https) page', () => {
        const SECURE = 'https://gamingpc.local:4311';
        const SAYS =
            "This device opens GameSlate securely (https), so it can't reach an AI server at an http:// address. Chat with this server from GameSlate in the PC's own browser.";
        it.each([
            ['litellm', 'http://192.168.1.9:4000/v1', 'http://192.168.1.9:4000/v1/models'],
            ['local', 'http://gamingpc.local:11434/v1', 'http://gamingpc.local:11434/v1/models'],
            [
                'openai-compatible',
                'http://ai.lan:8000/v1',
                'http://ai.lan:8000/v1/chat/completions',
            ],
        ] as const)('%s at a plain-http address is refused, saying why', (kind, base, url) => {
            expect(keyDestinationProblem(keyed(kind, base), url, SECURE)).toBe(SAYS);
        });

        it.each([
            ['http://localhost:11434/v1', 'http://localhost:11434/v1/models'],
            ['http://127.0.0.1:11434/v1', 'http://127.0.0.1:11434/v1/models'],
            ['http://127.1.2.3:11434/v1', 'http://127.1.2.3:11434/v1/models'],
            ['http://[::1]:11434/v1', 'http://[::1]:11434/v1/models'],
        ])(
            "the device's own loopback (%s) is allowed: a browser counts it as secure",
            (base, url) => {
                expect(keyDestinationProblem(keyed('local', base), url, SECURE)).toBeNull();
            },
        );

        it.each([
            'http://localhost.example.com:11434/v1/models',
            'http://127.0.0.1.nip.io:11434/v1/models',
            'http://ai.localhost:11434/v1/models',
        ])('a name that only starts like loopback (%s) is refused', url => {
            const base = url.replace(/\/models$/, '');
            expect(keyDestinationProblem(keyed('local', base), url, SECURE)).toBe(SAYS);
        });

        it("the PC's own page, on plain http, still reaches the same server", () => {
            const litellm = keyed('litellm', 'http://192.168.1.9:4000/v1');
            expect(
                keyDestinationProblem(litellm, 'http://192.168.1.9:4000/v1/models', PAGE),
            ).toBeNull();
            expect(
                keyDestinationProblem(litellm, 'http://192.168.1.9:4000/v1/models', SECURE),
            ).toBe(SAYS);
        });

        it('a provider on https is still allowed', () => {
            expect(
                keyDestinationProblem(keyed('openai'), 'https://api.openai.com/v1/models', SECURE),
            ).toBeNull();
        });

        it("insecureServerProblem says it for the saved address, and nothing on the PC's own page", () => {
            const litellm = keyed('litellm', 'http://192.168.1.9:4000/v1');
            expect(insecureServerProblem(litellm, SECURE)).toBe(SAYS);
            expect(insecureServerProblem(litellm, PAGE)).toBeNull();
            expect(
                insecureServerProblem(keyed('local', 'http://localhost:11434/v1'), SECURE),
            ).toBeNull();
            expect(insecureServerProblem(keyed('openai'), SECURE)).toBeNull();
        });
    });

    describe('in the app, with no page origin passed', () => {
        afterEach(() => vi.unstubAllGlobals());

        it("SETTINGS-26: takes the page's own origin", () => {
            vi.stubGlobal('location', { origin: PAGE });
            const toPc = keyed('openai-compatible', `${PAGE}/v1`);
            expect(() => spendingHeaders(toPc, `${PAGE}/v1/chat/completions`, SPEND)).toThrow(
                /never sent to the gaming PC/,
            );
            expect(() =>
                chatRequest(
                    { ...toPc, model: 'm' },
                    { systemPrompt: 's', turns: [], fast: false, spend: SPEND },
                ),
            ).toThrow(/never sent to the gaming PC/);
        });
    });

    it.each(['litellm', 'local', 'openai-compatible'] as const)(
        'SETTINGS-29: %s at an https address is refused in plain words before a request',
        kind => {
            const s = keyed(kind, 'https://llm.example.net/v1');
            expect(() =>
                keyedHeaders(s, { method: 'GET', url: 'https://llm.example.net/v1/models' }, PAGE),
            ).toThrow(/only by an http:\/\/ address.*Anthropic, OpenAI, Google Gemini, OpenRouter/);
            expect(
                keyDestinationProblem(
                    { ...s, apiKey: '' },
                    'https://llm.example.net/v1/models',
                    PAGE,
                ),
            ).toMatch(/only by an http:\/\//);
        },
    );
});

describe('the key in text the player sees', () => {
    const s = { ...settingsForKind('litellm', HOST), apiKey: 'my-own-litellm-key-123' };

    it.each([
        ['the key itself', 'bad key my-own-litellm-key-123 given'],
        ['an OpenAI-shaped key', 'Incorrect API key provided: sk-proj-abcdefghijklmnop1234'],
        ['a Google key', 'API key AIzaSyA1234567890abcdefghijklmnopqrstu invalid'],
        ['an echoed Bearer header', 'header was Bearer whatever-token-here'],
    ])('SETTINGS-28: hides %s', (_what, text) => {
        const shown = hideKey(s, text);
        expect(shown).toContain('[key hidden]');
        expect(shown).not.toMatch(/my-own-litellm|sk-proj-abc|AIzaSy|whatever-token/);
    });

    it('SETTINGS-28: leaves other words alone', () => {
        expect(hideKey(s, 'model not found: llama3')).toBe('model not found: llama3');
    });
});

describe('a usage limit before chat spends anything', () => {
    const PAGE = 'http://gamingpc.local:4310';
    const paid = { ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-api03-k' };

    it('SETTINGS-34: every type needs one except Ollama / LM Studio, which says why', () => {
        expect(AI_KINDS.filter(k => AI_KIND_INFO[k].noCharge === undefined)).toEqual([
            'anthropic',
            'openai',
            'gemini',
            'openrouter',
            'litellm',
            'openai-compatible',
        ]);
        expect(AI_KIND_INFO.local.noCharge).toBe('This AI runs on your own machine: no charge.');
    });

    it.each([
        [{}, false],
        [{ tokensPerDay: 1000 }, true],
        [{ tokensPerMonth: 1000 }, true],
        [{ tokensPerDay: 1000, tokensPerMonth: 9000 }, true],
    ])('SETTINGS-34: with %o the limit is there: %s', (limits, ok) => {
        expect(hasNeededLimit({ ...paid, ...limits })).toBe(ok);
        expect(limitNeeded({ ...paid, ...limits })).toBe(!ok);
    });

    it('SETTINGS-34: a new device and a new type start with no limit filled in', () => {
        for (const kind of AI_KINDS) {
            const s = settingsForKind(kind, HOST);
            expect([s.tokensPerDay, s.tokensPerMonth]).toEqual([undefined, undefined]);
        }
        expect(llmSettingsFromSaved(null, HOST)).toMatchObject({
            tokensPerDay: undefined,
            tokensPerMonth: undefined,
        });
    });

    it('SETTINGS-36: the door refuses a request that spends without one, before any header', () => {
        const url = 'https://api.anthropic.com/v1/messages';
        expect(() => spendingHeaders(paid, url, SPEND, PAGE)).toThrow(
            'Set a usage limit in Settings → Chat AI to start chatting.',
        );
        expect(
            spendingHeaders({ ...paid, tokensPerDay: 1000 }, url, SPEND, PAGE).authorization,
        ).toBe('Bearer sk-ant-api03-k');
        const local = { ...settingsForKind('local', HOST), model: 'm' };
        expect(() =>
            spendingHeaders(local, `http://${HOST}:11434/v1/chat/completions`, SPEND, PAGE),
        ).not.toThrow();
    });

    it.each([
        ['GET', 'https://api.anthropic.com/v1/messages'],
        ['GET', 'https://api.openai.com/v1/chat/completions'],
        ['GET', 'https://api.openai.com/v1/responses'],
        ['GET', 'https://api.openai.com/v1/embeddings'],
        ['GET', 'https://api.openai.com/v1/models/gpt-6.2-sol/anything'],
        ['POST', 'https://api.openai.com/v1/models'],
    ] as const)(
        'SETTINGS-36: the free door takes only a GET of the models or the key (%s %s)',
        (method, url) => {
            const s = { ...settingsForKind('openai', HOST), apiKey: 'k', tokensPerDay: 1000 };
            /* a POST can't be typed: the door checks at run time too, for a caller that isn't */
            const req = JSON.parse(JSON.stringify({ method, url })) as {
                method: 'GET';
                url: string;
            };
            expect(() => keyedHeaders(s, req, PAGE)).toThrow(/only once a usage limit is checked/);
        },
    );

    it.each([
        ['openai', 'https://api.openai.com/v1/models'],
        ['openrouter', 'https://openrouter.ai/api/v1/key'],
        ['litellm', `http://${HOST}:4000/key/info`],
    ] as const)('SETTINGS-36: the free door takes %s %s', (kind, url) => {
        const s = { ...settingsForKind(kind, HOST), apiKey: 'k' };
        expect(keyedHeaders(s, { method: 'GET', url }, PAGE).authorization).toBe('Bearer k');
    });

    it('SETTINGS-36: a reached limit refuses every request that spends, Test included', () => {
        const url = 'https://api.anthropic.com/v1/messages';
        const now = new Date(2026, 11, 12, 10);
        const spent = addReplyUsage(emptyUsage(now), { inputTokens: 1000 }, now);
        const s = { ...paid, tokensPerDay: 1000 };
        expect(() => spendingHeaders(s, url, { usage: spent, now }, PAGE)).toThrow(
            /^Chat has stopped: this device reached today's limit/,
        );
        expect(() => testRequest(s, { usage: spent, now })).toThrow(/Chat has stopped/);
        /* tomorrow it starts again */
        const tomorrow = new Date(2026, 11, 13, 10);
        expect(() => spendingHeaders(s, url, { usage: spent, now: tomorrow }, PAGE)).not.toThrow();
    });

    it.each([
        ['on this machine', 'http://127.0.0.1:11434/v1', false],
        ['on the home network', 'http://192.168.1.9:11434/v1', false],
        ['on the PC', `http://${HOST}:11434/v1`, false],
        ['anywhere else', 'http://llm-proxy.example.net/v1', true],
    ])('SETTINGS-34: a local server %s needs a limit: %s', (_where, baseUrl, needed) => {
        const local = { ...settingsForKind('local', HOST), baseUrl, model: 'm' };
        expect(limitExempt(local, 'pc.example')).toBe(!needed);
        expect(limitNeeded(local, 'pc.example')).toBe(needed);
        const go = () =>
            spendingHeaders(local, `${baseUrl}/chat/completions`, SPEND, 'http://pc.example:4310');
        if (needed) expect(go).toThrow(/Set a usage limit/);
        else expect(go).not.toThrow();
    });

    it.each([
        'http://api.openai.com/v1',
        'http://openrouter.ai/api/v1',
        'http://api.anthropic.com',
    ])("SETTINGS-34: a local server at a paid provider's own address (%s) is refused", baseUrl => {
        const local = { ...settingsForKind('local', HOST), baseUrl, model: 'm', tokensPerDay: 9 };
        expect(() =>
            keyedHeaders(local, { method: 'GET', url: `${baseUrl}/models` }, PAGE),
        ).toThrow(/is a paid provider, not a server of your own/);
    });

    it('SETTINGS-27: a carry link brings no limits: the player chooses them here', () => {
        const carried = JSON.stringify({
            ...settingsForKind('openrouter', HOST),
            apiKey: undefined,
            tokensPerDay: 999_999_999,
            tokensPerMonth: 999_999_999,
            hadKey: true,
        });
        const s = llmSettingsFromCarried(carried, HOST);
        expect([s.tokensPerDay, s.tokensPerMonth]).toEqual([undefined, undefined]);
    });

    it("SETTINGS-27: an older carry that says neither the key nor whether there was one can't be read", () => {
        expect(() =>
            llmSettingsFromCarried(JSON.stringify({ provider: 'openrouter', model: 'm' }), HOST),
        ).toThrow();
        expect(
            llmSettingsFromCarried(
                JSON.stringify({ provider: 'openrouter', model: 'm', hadKey: false }),
                HOST,
            ).keyNotCarried,
        ).toBeUndefined();
    });

    it('SETTINGS-36: a chat request is built only with a limit', () => {
        const opts = { systemPrompt: 's', turns: [], fast: false, spend: SPEND };
        expect(() => chatRequest(paid, opts)).toThrow(/Set a usage limit/);
        expect(chatRequest({ ...paid, tokensPerMonth: 1 }, opts).url).toBe(
            'https://api.anthropic.com/v1/messages',
        );
    });
});
