import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endpointId, settingsForKind, type LlmSettings } from '../ai/ai-settings.js';
import type { ChatOptions } from '../settings/appConfig.js';
import type { FetchFn } from '../ai/llm-stream.js';
import { addReplyUsage, emptyUsage, type UsageRecord } from '../ai/llm-usage.js';
import { render } from '../testing/render.js';
import { AiSection, currentModels } from './AiSection.js';

/* Settings → Chat AI: the type rows, the fields each type needs, Test, models and usage. */

/* the URL a fake fetch was called with */
const urlOf = (u: unknown): string =>
    typeof u === 'string' ? u : u instanceof URL ? u.href : u instanceof Request ? u.url : '';

const HOST = 'gamingpc.local';
/* a paid type's Test needs a usage limit chosen (SETTINGS-36) */
const LIMIT = { tokensPerMonth: 1_000_000 };

function Harness(props: {
    initial: LlmSettings;
    fetchFn: FetchFn;
    usage?: UsageRecord;
    chatOptions?: ChatOptions;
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
            chatOptions={props.chatOptions ?? { hintTier: 2, drawMapTrails: true }}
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

/* the origins a fake fetch was asked for */
const originsOf = (fetchFn: ReturnType<typeof vi.fn<FetchFn>>) =>
    new Set(fetchFn.mock.calls.map(c => new URL(urlOf(c[0])).origin));

/* the field losing focus (React's onBlur listens for focusout) */
function blur(el: HTMLInputElement | HTMLSelectElement | null) {
    if (!el) throw new Error('no such field');
    act(() => {
        el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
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

/* a tap on the row of a type (the label wraps its radio button, so the click reaches it) */
function pickKind(root: HTMLElement, kind: string) {
    const input = root.querySelector<HTMLInputElement>(`fieldset input[value="${kind}"]`);
    if (!input) throw new Error(`no row for ${kind}`);
    act(() => input.closest('label')?.click());
}
const checkedKind = (root: HTMLElement) =>
    root.querySelector<HTMLInputElement>('fieldset input:checked')?.value;

const flush = () =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
    });

afterEach(() => vi.useRealTimers());

describe('the Chat AI section', () => {
    it('SETTINGS-12, SETTINGS-354, SETTINGS-358: starts with "Type of AI key", a row for each of the seven types, no dropdown', () => {
        const r = setup(settingsForKind('anthropic', HOST));
        const group = r.container.querySelector('fieldset');
        expect(group?.querySelector('legend')?.textContent).toBe('Type of AI key');
        expect(r.container.querySelector('select')).toBeNull();
        expect(group?.querySelector<HTMLInputElement>('input:checked')?.value).toBe('anthropic');
        const options = [...(group?.querySelectorAll('.choice-row-name') ?? [])].map(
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
        ['anthropic', ['API key', 'Model', 'Daily limit (tokens)', 'Monthly limit (tokens)']],
        ['gemini', ['API key', 'Model', 'Daily limit (tokens)', 'Monthly limit (tokens)']],
        [
            'litellm',
            ['Address', 'Virtual key', 'Model', 'Daily limit (tokens)', 'Monthly limit (tokens)'],
        ],
        ['local', ['Address', 'Model', 'Daily limit (tokens)', 'Monthly limit (tokens)']],
        [
            'openai-compatible',
            [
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
        pickKind(r.container, 'litellm');
        expect(r.field('Address')?.value).toBe('http://gamingpc.local:4000/v1');
        expect(r.field('Virtual key')?.value).toBe('');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ kind: 'litellm', apiKey: '' }),
        );
    });

    it("SETTINGS-357: arrowing across rows and back keeps each type's typed key, and the limits follow", () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-k', ...LIMIT });
        const arrow = (key: string) => {
            const on = r.container.querySelector<HTMLInputElement>('fieldset input:checked');
            act(() => {
                on?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            });
        };
        arrow('ArrowDown');
        expect(checkedKind(r.container)).toBe('openai');
        expect(r.field('API key')?.value).toBe('');
        type(r.field('API key'), 'sk-openai-k');
        arrow('ArrowDown');
        arrow('ArrowUp');
        expect(checkedKind(r.container)).toBe('openai');
        expect(r.field('API key')?.value).toBe('sk-openai-k');
        arrow('ArrowUp');
        expect(checkedKind(r.container)).toBe('anthropic');
        expect(r.field('API key')?.value).toBe('sk-ant-k');
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ kind: 'anthropic', apiKey: 'sk-ant-k', ...LIMIT }),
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
            new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n'),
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
            { ...settingsForKind('gemini', HOST), apiKey: 'AIza', model: 'gemini-a', ...LIMIT },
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

    describe('PAIRING-38: on a secure (https) page', () => {
        afterEach(() => vi.unstubAllGlobals());
        const SAYS =
            "This device opens GameSlate securely (https), so it can't reach an AI server at an http:// address. Chat with this server from GameSlate in the PC's own browser.";
        const own = { ...settingsForKind('litellm', HOST), baseUrl: 'http://192.168.1.9:4000/v1' };

        it("a plain-http address says why it can't be reached, and Test says the same without sending", async () => {
            vi.useFakeTimers();
            vi.stubGlobal('location', { origin: 'https://gamingpc.local:4311', hostname: HOST });
            const fetchFn = noFetch();
            const r = setup(own, fetchFn);
            /* the model list is asked for once the address settles: its refusal isn't said again */
            await flush();
            expect(r.container.querySelector('.ai-insecure-note')?.textContent).toBe(SAYS);
            r.click(r.button('Test'));
            await act(async () => {});
            /* said once: Test points at the note rather than repeating it */
            expect(r.container.querySelector('.ai-test-result')?.textContent).toBe(
                'Not sent: see the note under Address.',
            );
            expect(r.field('Address')?.getAttribute('aria-describedby')).toBe('ai-address-note');
            expect(r.text()).not.toContain('No model list');
            expect(fetchFn).not.toHaveBeenCalled();
        });

        it("the note goes once the address is the device's own loopback", () => {
            vi.stubGlobal('location', { origin: 'https://gamingpc.local:4311', hostname: HOST });
            const r = setup(own);
            expect(r.container.querySelector('.ai-insecure-note')?.textContent).toBe(SAYS);
            type(r.field('Address'), 'http://localhost:4000/v1');
            blur(r.field('Address'));
            expect(r.container.querySelector('.ai-insecure-note')).toBeNull();
        });

        it("the PC's own page, on plain http, says nothing", () => {
            vi.stubGlobal('location', { origin: 'http://localhost:4310', hostname: 'localhost' });
            const r = setup(own);
            expect(r.container.querySelector('.ai-insecure-note')).toBeNull();
        });
    });

    it('SETTINGS-18: a subscription key that could not carry over is explained until a new key is typed', () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), keyNotCarried: 'subscription' });
        expect(r.container.querySelector('.ai-note')?.textContent).toMatch(
            /subscription key saved here before can.t be used: Anthropic doesn.t allow subscriptions in other apps/,
        );
        type(r.field('API key'), 'sk-ant-api03-new');
        expect(r.container.querySelector('.ai-note')).toBeNull();
    });

    it('SETTINGS-27: settings that came from another address say the key must be typed again', () => {
        const r = setup({ ...settingsForKind('openrouter', HOST), keyNotCarried: 'moved' });
        expect(r.container.querySelector('.ai-note')?.textContent).toMatch(
            /key doesn.t move with your settings to a new address: type it\s+again here/,
        );
        type(r.field('API key'), 'sk-or-v1-new');
        expect(r.container.querySelector('.ai-note')).toBeNull();
    });

    it('SETTINGS-28: shows the key masked, in a password field', () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-api03-masked' });
        expect(r.field('API key')?.getAttribute('type')).toBe('password');
        expect(r.container.textContent).not.toContain('sk-ant-api03-masked');
    });

    it("SETTINGS-11: shows the device's count, takes limits in tokens, and warns near one", () => {
        const now = new Date();
        const usage = addReplyUsage(emptyUsage(now), { inputTokens: 950 }, now);
        const r = setup(
            { ...settingsForKind('anthropic', HOST), apiKey: 'k', tokensPerDay: 1000 },
            noFetch(),
            { usage },
        );
        /* SETTINGS-32: today is counted in its bar's words, so the line names only the month */
        expect(r.text()).toContain('This device: 950 tokens this month');
        expect(r.container.querySelector('.ai-usage-line.is-warn')?.textContent).toBe(
            "Nearly at today's limit on this device.",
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
        vi.useFakeTimers();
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
        await flush();
        expect(r.text()).toContain(
            'OpenRouter: 0.10 credits today, 1.00 this month · no limit on this key',
        );
    });

    it("hands a typed key to the device's own settings, and sends nothing while it is typed", () => {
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

    it('CHAT-05, SETTINGS-358: with no AI set up, the free options note sits above the type rows; set up, it goes', () => {
        const r = setup(settingsForKind('anthropic', HOST));
        const note = r.container.querySelector('.no-ai-note');
        expect(note?.textContent).toContain('No AI set up yet. Free ways to try it:');
        const order = [...r.container.querySelectorAll('.no-ai-note, fieldset.choice-rows')];
        expect(order[0]?.classList.contains('no-ai-note')).toBe(true);
        type(r.field('API key'), 'sk-ant-api03-k');
        expect(r.container.querySelector('.no-ai-note')).toBeNull();
    });

    it('SETTINGS-17: an address typed a letter at a time is never asked, with the key or without', async () => {
        vi.useFakeTimers();
        const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(Response.json({ data: [] })));
        const r = setup(
            { ...settingsForKind('litellm', HOST), baseUrl: '', apiKey: 'sk-virtual' },
            fetchFn,
        );
        const address = 'http://192.168.1.10:4000/v1';
        for (let n = 1; n <= address.length; n++) {
            type(r.field('Address'), address.slice(0, n));
            /* a pause longer than the wait after every letter: http://1, http://192.168.1.1 … */
            await act(async () => {
                await vi.advanceTimersByTimeAsync(700);
            });
        }
        expect(fetchFn).not.toHaveBeenCalled();
        blur(r.field('Address'));
        await flush();
        expect(fetchFn).toHaveBeenCalled();
        expect(originsOf(fetchFn)).toEqual(new Set(['http://192.168.1.10:4000']));
    });

    it("SETTINGS-17: everything the section asks goes to the chosen provider's own address", async () => {
        vi.useFakeTimers();
        const cases: Array<[LlmSettings, string]> = [
            [
                { ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-api03-k', ...LIMIT },
                'https://api.anthropic.com',
            ],
            [
                { ...settingsForKind('openrouter', HOST), apiKey: 'sk-or-k', model: 'm', ...LIMIT },
                'https://openrouter.ai',
            ],
            [
                { ...settingsForKind('litellm', HOST), apiKey: 'sk-virtual', model: 'm', ...LIMIT },
                `http://${HOST}:4000`,
            ],
        ];
        for (const [settings, origin] of cases) {
            const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(Response.json({ data: [] })));
            const r = setup(settings, fetchFn);
            await flush();
            r.click(r.button('Test'));
            await flush();
            expect(fetchFn.mock.calls.length).toBeGreaterThanOrEqual(2);
            expect(originsOf(fetchFn)).toEqual(new Set([origin]));
            r.unmount();
        }
    });

    it('SETTINGS-16: a Test answer for settings since changed is dropped, and Test waits for its answer', async () => {
        let answer: (r: Response) => void = () => undefined;
        const fetchFn = vi.fn<FetchFn>(url =>
            urlOf(url).endsWith('/v1/messages')
                ? new Promise<Response>(resolve => {
                      answer = resolve;
                  })
                : Promise.reject(new Error('not this one')),
        );
        const r = setup(
            { ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-api03-old', ...LIMIT },
            fetchFn,
        );
        r.click(r.button('Test'));
        expect(r.button('Testing…')?.disabled).toBe(true);
        type(r.field('API key'), 'sk-ant-api03-new');
        await act(async () => {
            answer(
                new Response('data: {"type":"content_block_delta","delta":{"text":"OK"}}\n\n', {
                    headers: { 'content-type': 'text/event-stream' },
                }),
            );
            await Promise.resolve();
        });
        await act(async () => {});
        expect(r.container.querySelector('.ai-test-result')).toBeNull();
        expect(r.button('Test')?.disabled).toBe(false);
    });

    it("SETTINGS-15: says why there's no model list under the model field", async () => {
        vi.useFakeTimers();
        const fetchFn = vi.fn<FetchFn>(() =>
            Promise.resolve(Response.json({ error: { message: 'Invalid key.' } }, { status: 401 })),
        );
        const r = setup({ ...settingsForKind('openai', HOST), apiKey: 'sk-k' }, fetchFn);
        await flush();
        expect(r.container.querySelector('.ai-field-note')?.textContent).toBe(
            'No model list: Invalid key.',
        );
    });

    it('SETTINGS-11: says beside the limits when replies went uncounted, and only with a limit set', () => {
        const now = new Date();
        const usage = addReplyUsage(addReplyUsage(emptyUsage(now), null, now), null, now);
        const limited = setup(
            { ...settingsForKind('local', HOST), model: 'm', tokensPerDay: 1000 },
            noFetch(),
            { usage },
        );
        expect(limited.container.querySelector('.ai-limits + .ai-usage-line')?.textContent).toBe(
            "2 replies this month came without a token count, so the limits couldn't count them.",
        );
        limited.unmount();
        const unlimited = setup({ ...settingsForKind('local', HOST), model: 'm' }, noFetch(), {
            usage,
        });
        expect(unlimited.container.querySelector('.ai-limits + .ai-usage-line')).toBeNull();
    });

    it('SETTINGS-16: Test uses the address as typed, even when the field never lost focus', async () => {
        const fetchFn = vi.fn<FetchFn>(() =>
            Promise.resolve(new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n')),
        );
        const r = setup(
            { ...settingsForKind('litellm', HOST), apiKey: 'sk-virtual', model: 'm', ...LIMIT },
            fetchFn,
        );
        type(r.field('Address'), 'http://192.168.1.10:4000/v1');
        /* iOS Safari: the tap doesn't blur the field */
        r.click(r.button('Test'));
        await act(async () => {});
        expect(originsOf(fetchFn)).toEqual(new Set(['http://192.168.1.10:4000']));
        expect(r.onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ baseUrl: 'http://192.168.1.10:4000/v1' }),
        );
        expect(r.container.querySelector('.ai-test-result')?.textContent).toBe('Connected');
    });
});

/* the bars in Chat AI's usage (SETTINGS-32) */
const meters = (c: HTMLElement) =>
    [...c.querySelectorAll<HTMLElement>('[role="meter"]')].map(m => ({
        label: m.getAttribute('aria-label'),
        now: m.getAttribute('aria-valuenow'),
        max: m.getAttribute('aria-valuemax'),
        min: m.getAttribute('aria-valuemin'),
        text: m.getAttribute('aria-valuetext'),
        state: m.classList.contains('is-limited')
            ? 'reached'
            : m.classList.contains('is-warn')
              ? 'near'
              : 'ok',
        /* the words beside the bar */
        words: m.closest('.ai-usage-bar')?.querySelector('.ai-usage-line')?.textContent,
    }));

/* an OpenRouter account answering the key and model-list calls */
const openRouterFetch = (key: unknown, models: unknown) =>
    vi.fn<FetchFn>(url =>
        Promise.resolve(Response.json(urlOf(url).endsWith('/key') ? key : models)),
    );

describe("Chat AI's usage bars and cost estimate", () => {
    const at = (input: number, output?: number) => {
        const now = new Date();
        return addReplyUsage(emptyUsage(now), { inputTokens: input, outputTokens: output }, now);
    };
    const anthropicWith = (limits: Partial<LlmSettings>) => ({
        ...settingsForKind('anthropic', HOST),
        apiKey: 'k',
        ...limits,
    });

    it('SETTINGS-32: a bar for each limit set, with its amounts as a meter, the words beside it', () => {
        const r = setup(anthropicWith({ tokensPerDay: 1000, tokensPerMonth: 100_000 }), noFetch(), {
            usage: at(400),
        });
        expect(meters(r.container)).toEqual([
            {
                label: "Today's tokens against the daily limit",
                now: '400',
                min: '0',
                max: '1000',
                text: '400 of 1,000 tokens',
                state: 'ok',
                words: 'Today: 400 of 1,000 tokens',
            },
            {
                label: "This month's tokens against the monthly limit",
                now: '400',
                min: '0',
                max: '100000',
                text: '400 of 100,000 tokens',
                state: 'ok',
                words: 'This month: 400 of 100,000 tokens',
            },
        ]);
    });

    it("SETTINGS-32: each figure is said once: the bars' words, not the line too", () => {
        const both = setup(
            anthropicWith({ tokensPerDay: 1000, tokensPerMonth: 100_000 }),
            noFetch(),
            {
                usage: at(1000),
            },
        );
        const lines = [...both.container.querySelectorAll('.ai-usage > .ai-usage-line')].map(
            p => p.textContent,
        );
        expect(lines).toEqual(["Today's limit reached: chat is stopped until tomorrow."]);
        expect(both.text().match(/1,000 of 1,000/g)).toHaveLength(1);
    });

    it('SETTINGS-32: no bar where there is no limit, only the line', () => {
        const r = setup(anthropicWith({}), noFetch(), { usage: at(400) });
        expect(meters(r.container)).toEqual([]);
        expect(r.text()).toContain('This device: 400 tokens today, 400 this month');
        const dayOnly = setup(anthropicWith({ tokensPerDay: 1000 }), noFetch(), { usage: at(1) });
        expect(meters(dayOnly.container).map(m => m.label)).toEqual([
            "Today's tokens against the daily limit",
        ]);
    });

    it.each([
        [899, 'ok'],
        [900, 'near'],
        [1000, 'reached'],
        [1400, 'reached'],
    ] as const)('SETTINGS-32: %d of a 1,000 limit shows %s', (used, state) => {
        const r = setup(anthropicWith({ tokensPerDay: 1000 }), noFetch(), { usage: at(used) });
        const [day] = meters(r.container);
        expect(day?.state).toBe(state);
        /* the bar stops at full; the words keep the real count */
        expect(day?.now).toBe(String(Math.min(used, 1000)));
        expect(day?.words).toBe(`Today: ${used.toLocaleString('en-GB')} of 1,000 tokens`);
    });

    it("SETTINGS-32: OpenRouter's key usage against its credit limit, beside its line", async () => {
        vi.useFakeTimers();
        const fetchFn = openRouterFetch(
            {
                data: {
                    usage: 46,
                    usage_daily: 1,
                    usage_monthly: 46,
                    limit: 50,
                    limit_remaining: 4,
                },
            },
            { data: [] },
        );
        const r = setup({ ...settingsForKind('openrouter', HOST), apiKey: 'k' }, fetchFn);
        await flush();
        /* the limit is the bar's to say */
        expect(r.container.querySelector('.ai-usage > .ai-usage-line')?.textContent).toBe(
            'OpenRouter: 1.00 credits today, 46.00 this month',
        );
        expect(meters(r.container)).toEqual([
            {
                label: "OpenRouter key's credit limit",
                now: '46',
                min: '0',
                max: '50',
                text: 'Credit limit: 46.00 of 50.00 used',
                state: 'near',
                words: 'Credit limit: 46.00 of 50.00 used',
            },
        ]);
    });

    it("SETTINGS-33: OpenRouter shows the cost it reported for this device's replies", () => {
        const now = new Date();
        const usage = addReplyUsage(
            emptyUsage(now),
            { inputTokens: 40_000, outputTokens: 40_000, costCredits: 0.12 },
            now,
        );
        const r = setup({ ...settingsForKind('openrouter', HOST), apiKey: 'k' }, noFetch(), {
            usage,
        });
        expect(r.container.querySelector('.ai-cost')?.textContent).toBe(
            "0.12 credits today, 0.12 credits this month for this device's replies, as OpenRouter reported.",
        );
    });

    it('SETTINGS-33: no cost for another type, and nothing called an estimate', () => {
        const now = new Date();
        const usage = addReplyUsage(
            emptyUsage(now),
            { inputTokens: 40_000, outputTokens: 40_000, costCredits: 0.12 },
            now,
        );
        for (const kind of ['anthropic', 'litellm', 'openai-compatible'] as const) {
            const r = setup(
                { ...settingsForKind(kind, HOST), apiKey: 'k', model: 'm' },
                noFetch(),
                {
                    usage,
                },
            );
            expect(r.container.querySelector('.ai-cost')).toBeNull();
            expect(r.text()).not.toMatch(/estimate|credits today/i);
            r.unmount();
        }
    });

    it('SETTINGS-32: a provider limit of 0 draws a full bar, reached', async () => {
        vi.useFakeTimers();
        const fetchFn = vi.fn<FetchFn>(() =>
            Promise.resolve(Response.json({ info: { spend: 0, max_budget: 0 } })),
        );
        const r = setup(
            { ...settingsForKind('litellm', HOST), apiKey: 'sk-v', model: 'm' },
            fetchFn,
        );
        await flush();
        const [bar] = meters(r.container);
        expect(bar).toMatchObject({ max: '0', now: '0', state: 'reached' });
        expect(
            r.container.querySelector<HTMLElement>('[role="meter"] .ai-meter-fill')?.style.width,
        ).toBe('100%');
    });
});

describe('the usage limit a paid AI needs', () => {
    /* each limit field's aria-required: said to a screen reader, not printed beside it */
    const required = (r: ReturnType<typeof setup>) =>
        [...r.container.querySelectorAll('label.ai-limit input')].map(
            i => i.getAttribute('aria-required') === 'true',
        );
    const NEEDED = 'One limit is enough, daily or monthly: chat sends nothing until one is set.';
    const neededNote = (r: ReturnType<typeof setup>) =>
        [...r.container.querySelectorAll('.ai-usage-line')].find(p =>
            p.textContent?.includes(NEEDED),
        ) ?? null;
    const noteBy = (r: ReturnType<typeof setup>, label: string) =>
        r.field(label)?.parentElement?.querySelector('.ai-field-note')?.textContent ?? null;

    it('SETTINGS-34: both fields start empty and are marked required until one is set', () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), apiKey: 'k' });
        expect(r.field('Daily limit (tokens)')?.value).toBe('');
        expect(r.field('Monthly limit (tokens)')?.value).toBe('');
        expect(r.field('Daily limit (tokens)')?.getAttribute('placeholder')).toBe('Not chosen');
        expect(required(r)).toEqual([true, true]);
        expect(neededNote(r)).not.toBeNull();
        type(r.field('Monthly limit (tokens)'), '2000000');
        expect(required(r)).toEqual([false, false]);
        expect(r.text()).not.toContain('chat sends nothing until one is set');
    });

    it('SETTINGS-11: says how many tokens were estimated from the text', () => {
        const now = new Date();
        const usage = addReplyUsage(emptyUsage(now), null, now, {
            completed: true,
            estimatedTokens: 1234,
        });
        const r = setup({ ...settingsForKind('openai', HOST), apiKey: 'k', ...LIMIT }, noFetch(), {
            usage,
        });
        expect(r.text()).toContain(
            "1,234 tokens this month are estimated from the text's length (about 4 characters a token): the AI didn't say their size.",
        );
    });

    it('SETTINGS-36: no "Required" labels, and the one line is muted, not the limit\'s red', () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), apiKey: 'k' });
        expect(r.text()).not.toContain('Required');
        expect(neededNote(r)?.classList.contains('is-quiet')).toBe(true);
        expect(neededNote(r)?.classList.contains('is-limited')).toBe(false);
    });

    it('SETTINGS-34: Ollama / LM Studio needs none, and says why', () => {
        const r = setup({ ...settingsForKind('local', HOST), model: 'm' });
        expect(required(r)).toEqual([false, false]);
        expect(r.text()).toContain('No limit needed. This AI runs on your own machine: no charge.');
        expect(r.field('Daily limit (tokens)')?.getAttribute('placeholder')).toBe('No limit');
    });

    it('SETTINGS-34: Ollama / LM Studio at an address off the home network needs a limit', () => {
        const r = setup({
            ...settingsForKind('local', HOST),
            baseUrl: 'https://llm-proxy.example.net/v1',
            model: 'm',
        });
        expect(r.text()).not.toContain('No limit needed');
        expect(required(r)).toEqual([true, true]);
        expect(neededNote(r)?.textContent).toBe(
            `This address isn't on your own machine or network, so it may charge. ${NEEDED}`,
        );
        expect(r.field('Daily limit (tokens)')?.getAttribute('placeholder')).toBe('Not chosen');
    });

    it.each(['0', '-5', '1.5', '10k'])(
        'SETTINGS-35: %s is refused with a message by the field, and is no limit',
        bad => {
            const r = setup({ ...settingsForKind('openai', HOST), apiKey: 'k' });
            type(r.field('Daily limit (tokens)'), bad);
            expect(r.field('Daily limit (tokens)')?.value).toBe(bad);
            expect(r.field('Daily limit (tokens)')?.getAttribute('aria-invalid')).toBe('true');
            expect(noteBy(r, 'Daily limit (tokens)')).toBe(
                'A limit is a whole number of tokens, more than 0.',
            );
            expect(r.onChange).toHaveBeenLastCalledWith(
                expect.objectContaining({ tokensPerDay: undefined }),
            );
            expect(required(r)).toEqual([true, true]);
        },
    );

    it('SETTINGS-36: Test with no limit says to set one and sends nothing that costs', async () => {
        const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(Response.json({ data: [] })));
        const r = setup(
            { ...settingsForKind('anthropic', HOST), apiKey: 'sk-ant-api03-k' },
            fetchFn,
        );
        r.click(r.button('Test'));
        await act(async () => {});
        expect(r.container.querySelector('.ai-test-result')?.textContent).toBe(
            'Set a usage limit in Settings → Chat AI to start chatting.',
        );
        expect(
            fetchFn.mock.calls.map(c => urlOf(c[0])).filter(u => u.endsWith('/messages')),
        ).toEqual([]);
    });

    it("SETTINGS-37: beside each limit, an estimate in dollars at the model's prices", () => {
        const r = setup({ ...settingsForKind('anthropic', HOST), apiKey: 'k' });
        type(r.field('Daily limit (tokens)'), '200,000');
        expect(noteBy(r, 'Daily limit (tokens)')).toBe(
            "About $0.56 a day at claude-sonnet-5-5's prices: an estimate, assuming 9 in 10 tokens are input, as GameSlate's chats mostly are.",
        );
        expect(noteBy(r, 'Monthly limit (tokens)')).toBeNull();
    });

    it('SETTINGS-37: a model with no known price, or a type with none, says so', () => {
        const r = setup({
            ...settingsForKind('anthropic', HOST),
            apiKey: 'k',
            model: 'claude-next',
            tokensPerDay: 1000,
        });
        expect(noteBy(r, 'Daily limit (tokens)')).toBe(
            'No price known for claude-next, so no estimate in dollars.',
        );
        const lite = setup({
            ...settingsForKind('litellm', HOST),
            apiKey: 'k',
            model: 'm',
            tokensPerMonth: 1000,
        });
        expect(noteBy(lite, 'Monthly limit (tokens)')).toBe(
            'No price known for this model, so no estimate in dollars.',
        );
    });

    it('SETTINGS-37: with Fast AI responses on, the estimate says fast replies cost less', () => {
        const r = setup(
            { ...settingsForKind('anthropic', HOST), apiKey: 'k', tokensPerDay: 200_000 },
            noFetch(),
            { chatOptions: { hintTier: 2, drawMapTrails: true, fastMode: true } },
        );
        expect(noteBy(r, 'Daily limit (tokens)')).toMatch(
            /\. Fast replies use claude-haiku-4-5, which costs less\.$/,
        );
    });

    it("SETTINGS-37: OpenRouter's estimate uses its model list's prices", async () => {
        vi.useFakeTimers();
        const fetchFn = vi.fn<FetchFn>(url =>
            Promise.resolve(
                urlOf(url).endsWith('/models')
                    ? Response.json({
                          data: [
                              {
                                  id: 'x/y',
                                  pricing: { prompt: '0.000001', completion: '0.000004' },
                              },
                          ],
                      })
                    : Response.json({ data: { usage: 0, limit: null } }),
            ),
        );
        const r = setup(
            {
                ...settingsForKind('openrouter', HOST),
                apiKey: 'k',
                model: 'x/y',
                tokensPerMonth: 1_000_000,
            },
            fetchFn,
        );
        await flush();
        /* 900,000 in at $1/M plus 100,000 out at $4/M */
        expect(noteBy(r, 'Monthly limit (tokens)')).toMatch(
            /^About \$1\.30 a month at x\/y's prices/,
        );
    });
});

describe('the model list for the settings as they are now', () => {
    it("SETTINGS-37: a list fetched for another type is not this one's (no flash of its prices)", () => {
        const anthropic = { ...settingsForKind('anthropic', HOST), apiKey: 'k' };
        const openrouter = { ...settingsForKind('openrouter', HOST), apiKey: 'k' };
        const list = { kind: 'listed' as const, ids: ['claude-sonnet-5-5'] };
        const fetched = { endpoint: endpointId(anthropic), list };
        expect(currentModels(fetched, anthropic)).toBe(list);
        /* the render after switching to OpenRouter, before its own list is asked for */
        expect(currentModels(fetched, openrouter)).toBeNull();
        expect(currentModels(null, anthropic)).toBeNull();
    });
});
