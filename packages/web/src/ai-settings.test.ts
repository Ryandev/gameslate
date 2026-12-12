import { describe, expect, it } from 'vitest';
import {
    AI_KIND_INFO,
    AI_KINDS,
    llmSettingsFromSaved,
    modelFor,
    settingsForKind,
    settingsProblem,
} from './ai-settings.js';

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
