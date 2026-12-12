import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    AI_KIND_INFO,
    AI_KINDS,
    hasNeededLimit,
    hideKey,
    keyDestinationProblem,
    keyedHeaders,
    limitNeeded,
    llmSettingsFromSaved,
    modelFor,
    settingsForKind,
    settingsProblem,
    spendingHeaders,
} from './ai-settings.js';
import { chatRequest } from './ai-protocols.js';

const HOST = 'gamingpc.local';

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
        expect(modelFor(a, true)).toBe('claude-haiku-4-5');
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
        expect(() => keyedHeaders(tampered, 'https://evil.example/v1/models', PAGE)).toThrow(
            /only goes to https:\/\/api\.openai\.com/,
        );
    });

    it('SETTINGS-25: an editable type sends it only to the address saved in Settings', () => {
        const litellm = keyed('litellm', 'http://192.168.1.9:4000/v1');
        expect(keyDestinationProblem(litellm, 'http://192.168.1.9:4000/key/info', PAGE)).toBeNull();
        expect(keyDestinationProblem(litellm, 'http://192.168.1.10:4000/v1/models', PAGE)).toMatch(
            /only goes to http:\/\/192\.168\.1\.9:4000/,
        );
        expect(keyedHeaders(litellm, 'http://192.168.1.9:4000/v1/models', PAGE).authorization).toBe(
            'Bearer sk-test-key',
        );
    });

    it('SETTINGS-26: never sends it to the gaming PC, even when the address is the page', () => {
        const toPc = keyed('openai-compatible', `${PAGE}/v1`);
        expect(() => spendingHeaders(toPc, `${PAGE}/v1/chat/completions`, PAGE)).toThrow(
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
        expect(() => spendingHeaders(toPc, `${base}/chat/completions`, PAGE)).toThrow(
            /never sent to the gaming PC/,
        );
    });

    it('SETTINGS-26: a server of its own on the PC, on another port, still gets the key', () => {
        const litellm = keyed('litellm', 'http://gamingpc.local:4000/v1');
        expect(
            keyDestinationProblem(litellm, 'http://gamingpc.local:4000/v1/models', PAGE),
        ).toBeNull();
    });

    describe('in the app, with no page origin passed', () => {
        afterEach(() => vi.unstubAllGlobals());

        it("SETTINGS-26: takes the page's own origin", () => {
            vi.stubGlobal('location', { origin: PAGE });
            const toPc = keyed('openai-compatible', `${PAGE}/v1`);
            expect(() => spendingHeaders(toPc, `${PAGE}/v1/chat/completions`)).toThrow(
                /never sent to the gaming PC/,
            );
            expect(() =>
                chatRequest({ ...toPc, model: 'm' }, { systemPrompt: 's', turns: [], fast: false }),
            ).toThrow(/never sent to the gaming PC/);
        });
    });

    it.each(['litellm', 'local', 'openai-compatible'] as const)(
        'SETTINGS-29: %s at an https address is refused in plain words before a request',
        kind => {
            const s = keyed(kind, 'https://llm.example.net/v1');
            expect(() => keyedHeaders(s, 'https://llm.example.net/v1/models', PAGE)).toThrow(
                /only by an http:\/\/ address.*Anthropic, OpenAI, Google Gemini, OpenRouter/,
            );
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
        expect(() => spendingHeaders(paid, url, PAGE)).toThrow(
            'Set a usage limit in Settings → Chat AI to start chatting.',
        );
        expect(spendingHeaders({ ...paid, tokensPerDay: 1000 }, url, PAGE).authorization).toBe(
            'Bearer sk-ant-api03-k',
        );
        const local = { ...settingsForKind('local', HOST), model: 'm' };
        expect(() =>
            spendingHeaders(local, `http://${HOST}:11434/v1/chat/completions`, PAGE),
        ).not.toThrow();
    });

    it.each([
        'https://api.anthropic.com/v1/messages',
        'https://api.openai.com/v1/chat/completions',
    ])('SETTINGS-36: the free door refuses a request that spends (%s)', url => {
        const kind = url.includes('anthropic') ? 'anthropic' : 'openai';
        const s = { ...settingsForKind(kind, HOST), apiKey: 'k', tokensPerDay: 1000 };
        expect(() => keyedHeaders(s, url, PAGE)).toThrow(/only once a usage limit is checked/);
    });

    it('SETTINGS-36: a chat request is built only with a limit', () => {
        const opts = { systemPrompt: 's', turns: [], fast: false };
        expect(() => chatRequest(paid, opts)).toThrow(/Set a usage limit/);
        expect(chatRequest({ ...paid, tokensPerMonth: 1 }, opts).url).toBe(
            'https://api.anthropic.com/v1/messages',
        );
    });
});
