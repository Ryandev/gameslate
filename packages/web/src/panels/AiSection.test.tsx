import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind, type LlmSettings } from '../ai-settings.js';
import type { FetchFn } from '../llm-stream.js';
import { addReplyUsage, emptyUsage, type UsageRecord } from '../llm-usage.js';
import { render } from '../testing/render.js';
import { AiSection } from './AiSection.js';

/* Settings → Chat AI: the type dropdown, the fields each type needs, Test, models and usage. */

/* the URL a fake fetch was called with */
const urlOf = (u: unknown): string =>
    typeof u === 'string' ? u : u instanceof URL ? u.href : u instanceof Request ? u.url : '';

const HOST = 'gamingpc.local';

function Harness(props: {
    initial: LlmSettings;
    fetchFn: FetchFn;
    usage?: UsageRecord;
    onChange?: (s: LlmSettings) => void;
}) {
    const [s, setS] = useState(props.initial);
    return (
        <AiSection
            llmSettings={s}
            onChangeLlmSettings={next => {
                setS(next);
                props.onChange?.(next);
            }}
            chatOptions={{ hintTier: 2, drawMapTrails: true }}
            onChangeChatOptions={() => undefined}
            aiUsage={props.usage ?? emptyUsage(new Date())}
            fetchFn={props.fetchFn}
            pageHost={HOST}
        />
    );
}

const noFetch = () => vi.fn<FetchFn>(() => Promise.reject(new Error('no network in this test')));

function setup(
    initial: LlmSettings,
    fetchFn: FetchFn = noFetch(),
    extra: Partial<Parameters<typeof Harness>[0]> = {},
) {
    const onChange = vi.fn<(s: LlmSettings) => void>();
    const r = render(
        <Harness initial={initial} fetchFn={fetchFn} onChange={onChange} {...extra} />,
    );
    const field = (label: string) =>
        [...r.container.querySelectorAll('label.ai-field')]
            .find(l => l.querySelector('span')?.textContent === label)
            ?.querySelector<HTMLInputElement | HTMLSelectElement>('input, select') ?? null;
    const labels = () =>
        [...r.container.querySelectorAll('label.ai-field > span')].map(s => s.textContent);
    return { ...r, onChange, field, labels };
}

/* React reads a field's value through the prototype setter, then an input/change event */
function type(el: HTMLInputElement | HTMLSelectElement | null, value: string) {
    if (!el) throw new Error('no such field');
    const proto =
        el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    act(() => {
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
        el.dispatchEvent(
            new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
        );
    });
}

const flush = () =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
    });

afterEach(() => vi.useRealTimers());

describe('the Chat AI section', () => {
    it('SETTINGS-12: starts with the "Type of AI key" dropdown, listing the seven types', () => {
        const r = setup(settingsForKind('anthropic', HOST));
        expect(r.labels()[0]).toBe('Type of AI key');
        const options = [...(r.field('Type of AI key')?.querySelectorAll('option') ?? [])].map(
            o => o.textContent,
        );
        expect(options).toEqual([
            'Anthropic API key',
            'OpenAI API key',
            'Google Gemini',
            'OpenRouter',
            'LiteLLM (self-hosted)',
            'Ollama / LM Studio (local)',
            'Other OpenAI-compatible',
        ]);
    });

    it.each([
        [
            'anthropic',
            [
                'Type of AI key',
                'API key',
                'Model',
                'Daily limit (tokens)',
                'Monthly limit (tokens)',
            ],
        ],
        [
            'gemini',
            [
                'Type of AI key',
                'API key',
                'Model',
                'Daily limit (tokens)',
                'Monthly limit (tokens)',
            ],
        ],
        [
            'litellm',
            [
                'Type of AI key',
                'Address',
                'Virtual key',
                'Model',
                'Daily limit (tokens)',
                'Monthly limit (tokens)',
            ],
        ],
        [
            'local',
            [
                'Type of AI key',
                'Address',
                'Model',
                'Daily limit (tokens)',
                'Monthly limit (tokens)',
            ],
        ],
        [
            'openai-compatible',
            [
                'Type of AI key',
                'Address',
                'API key (optional)',
                'Model',
                'Daily limit (tokens)',
                'Monthly limit (tokens)',
            ],
        ],
    ] as const)('SETTINGS-13: %s shows only the fields it needs', (kind, fields) => {
        expect(setup(settingsForKind(kind, HOST)).labels()).toEqual(fields);
    });

    it('SETTINGS-13: choosing a self-hosted type fills in its usual address, and drops the old key', () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-k' });
        type(r.field('Type of AI key'), 'litellm');
        expect(r.field('Address')?.value).toBe('http://gamingpc.local:4000/v1');
        expect(r.field('Virtual key')?.value).toBe('');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ kind: 'litellm', apiKey: '' }),
        );
    });

    it("SETTINGS-15: the model field offers the provider's models, and still takes a typed name", async () => {
        vi.useFakeTimers();
        const fetchFn = vi.fn<FetchFn>(() =>
            Promise.resolve(Response.json({ data: [{ id: 'gemini-b' }, { id: 'gemini-a' }] })),
        );
        const r = setup({ ...settingsForKind('gemini', HOST), apiKey: 'AIza' }, fetchFn);
        await flush();
        const listed = [...r.container.querySelectorAll('#ai-model-list option')].map(o =>
            o.getAttribute('value'),
        );
        expect(listed).toEqual(['gemini-a', 'gemini-b']);
        expect(urlOf(fetchFn.mock.calls[0]?.[0])).toBe(
            'https://generativelanguage.googleapis.com/v1beta/openai/models',
        );
        type(r.field('Model'), 'my-own-model');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ model: 'my-own-model' }),
        );
    });

    it('SETTINGS-16: Test shows "Connected", or the provider\'s own words', async () => {
        const replies = [
            new Response('{}'),
            new Response(
                '{"error":{"message":"API key not valid. Please pass a valid API key."}}',
                { status: 400 },
            ),
        ];
        const fetchFn = vi.fn<FetchFn>(url =>
            Promise.resolve(
                urlOf(url).endsWith('/models')
                    ? Response.json({ data: [] })
                    : (replies.shift() ?? new Response('{}')),
            ),
        );
        const r = setup(
            { ...settingsForKind('gemini', HOST), apiKey: 'AIza', model: 'gemini-a' },
            fetchFn,
        );
        r.click(r.button('Test'));
        await act(async () => {});
        expect(r.container.querySelector('.ai-test-result')?.textContent).toBe('Connected');
        r.click(r.button('Test'));
        await act(async () => {});
        expect(r.container.querySelector('.ai-test-result')?.textContent).toBe(
            'API key not valid. Please pass a valid API key.',
        );
    });

    it('SETTINGS-18: a subscription key that could not carry over is explained until a new key is typed', () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), keyNotCarried: 'subscription' });
        expect(r.container.querySelector('.ai-note')?.textContent).toMatch(
            /subscription key saved here before can.t be used: Anthropic doesn.t allow subscriptions in other apps/,
        );
        type(r.field('API key'), 'sk-ant-api03-new');
        expect(r.container.querySelector('.ai-note')).toBeNull();
    });

    it("SETTINGS-11: shows the device's count, takes limits in tokens, and warns near one", () => {
        const now = new Date();
        const usage = addReplyUsage(emptyUsage(now), { inputTokens: 950 }, now);
        const r = setup(
            { ...settingsForKind('anthropic', HOST), apiKey: 'k', tokensPerDay: 1000 },
            noFetch(),
            { usage },
        );
        expect(r.text()).toContain('This device: 950 tokens today, 950 this month');
        expect(r.container.querySelector('.ai-usage-line.is-warn')?.textContent).toBe(
            "Nearly at today's limit on this device: 950 of 1,000 tokens used.",
        );
        type(r.field('Monthly limit (tokens)'), '50,000');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ tokensPerMonth: 50_000 }),
        );
        type(r.field('Daily limit (tokens)'), '');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ tokensPerDay: undefined }),
        );
    });

    it("SETTINGS-11: shows OpenRouter's own usage figures", async () => {
        const fetchFn = vi.fn<FetchFn>(url =>
            Promise.resolve(
                urlOf(url).endsWith('/key')
                    ? Response.json({
                          data: { usage: 1, usage_daily: 0.1, usage_monthly: 1, limit: null },
                      })
                    : Response.json({ data: [] }),
            ),
        );
        const r = setup({ ...settingsForKind('openrouter', HOST), apiKey: 'k' }, fetchFn);
        await act(async () => {});
        expect(r.text()).toContain(
            'OpenRouter: 0.10 credits today, 1.00 this month · no limit on this key',
        );
    });

    it("SETTINGS-17: what is typed is handed to the device's own settings, nothing is sent while typing", () => {
        const fetchFn = noFetch();
        const r = setup(settingsForKind('anthropic', HOST), fetchFn);
        type(r.field('API key'), 'sk-ant-api03-secret');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ apiKey: 'sk-ant-api03-secret' }),
        );
        expect(fetchFn).not.toHaveBeenCalled();
    });
    it("SETTINGS-19: How to set this up opens the type's steps over the page, and closes", () => {
        const r = setup(settingsForKind('local', HOST));
        r.click(r.button('How to set this up'));
        const sheet = r.container.querySelector('.ai-help-sheet');
        expect(sheet?.getAttribute('aria-label')).toBe('Ollama / LM Studio (local)');
        expect(sheet?.textContent).toContain('OLLAMA_ORIGINS');
        r.click(
            r.container.querySelector<HTMLButtonElement>('.ai-help-sheet [aria-label="Close"]') ??
                undefined,
        );
        expect(r.container.querySelector('.ai-help-sheet')).toBeNull();
    });

    it('CHAT-05: with no AI set up, the free options note sits above the dropdown; set up, it goes', () => {
        const r = setup(settingsForKind('anthropic', HOST));
        const note = r.container.querySelector('.no-ai-note');
        expect(note?.textContent).toContain('No AI set up yet. Free ways to try it:');
        const order = [...r.container.querySelectorAll('.no-ai-note, label.ai-field')];
        expect(order[0]?.classList.contains('no-ai-note')).toBe(true);
        type(r.field('API key'), 'sk-ant-api03-k');
        expect(r.container.querySelector('.no-ai-note')).toBeNull();
    });
});
