import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind, type AiKind, type LlmSettings } from '../ai/ai-settings.js';
import type { FetchFn } from '../ai/llm-stream.js';
import {
    flush,
    HOST,
    listing,
    noFetch,
    pick,
    press,
    setup,
    TEST,
    type,
    urlOf,
    type Section,
} from '../testing/aiSection.js';

/* Settings → Chat AI as four steps (SETTINGS-834 to 841). */

const KEY = 'AIza-a-made-up-key';
const LITE = 'gemini-3.5-flash-lite';
const FLASH = 'gemini-3.8-flash';
/* as Gemini lists them */
const GEMINI = [`models/${FLASH}`, `models/${LITE}`, 'models/gemini-4-neon'];
const MODEL = 'Model';
const LIMIT = 'Most it may use in a day';
/* 3,100 tokens a question */
const FIFTY = 155_000;
const TWO_HUNDRED = 620_000;

const gemini = (more: Partial<LlmSettings> = {}): LlmSettings => ({
    ...settingsForKind('gemini', HOST),
    apiKey: KEY,
    model: '',
    ...more,
});
const ready = gemini({ model: FLASH, tokensPerDay: FIFTY });
const lastSaved = (r: Section) => r.onChange.mock.calls.at(-1)?.[0];
const startButton = (r: Section) => r.button('Start chatting');

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T12:00:00'));
});
afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
});

describe('the key is checked by itself (SETTINGS-834)', () => {
    const refusing = (status: number, message: string) =>
        vi.fn<FetchFn>(() => Promise.resolve(Response.json({ error: { message } }, { status })));

    it('SETTINGS-834: a pasted key is checked with the free model list alone, and its step closes', async () => {
        const fetchFn = listing(GEMINI);
        const r = setup(gemini({ apiKey: '' }), fetchFn);
        expect(r.text()).toContain('It stays on this device.');
        type(r.field('API key'), KEY);
        expect(fetchFn).not.toHaveBeenCalled();
        await flush();
        expect(fetchFn.mock.calls.map(c => [urlOf(c[0]), c[1]?.method])).toEqual([
            ['https://generativelanguage.googleapis.com/v1beta/openai/models', 'GET'],
        ]);
        expect(r.finished()).toEqual(['AI: Google Gemini', 'Key: Key works']);
        expect(r.container.innerHTML).not.toContain(KEY);
    });

    it.each([
        ['gemini', 'Get a key from Google', 'https://aistudio.google.com/api-keys'],
        ['anthropic', 'Get a key from Anthropic', 'https://platform.claude.com/keys/api-keys'],
        ['openai', 'Get a key from OpenAI', 'https://platform.openai.com/api-keys'],
        ['openrouter', 'Get a key from OpenRouter', 'https://openrouter.ai/keys'],
    ] as const)("SETTINGS-834: %s links to the provider's own key page", (kind, words, url) => {
        const link = setup(settingsForKind(kind, HOST)).container.querySelector('a.ai-link');
        expect([link?.textContent, link?.getAttribute('href')]).toEqual([words, url]);
        expect(link?.getAttribute('rel')).toBe('noreferrer');
    });

    it.each([400, 401])(
        "SETTINGS-834: a key refused with %d keeps the step open with the provider's words",
        async status => {
            const r = setup(gemini(), refusing(status, 'API key not valid.'));
            await flush();
            expect(r.container.querySelector('.ai-check.is-error')?.textContent).toBe(
                'API key not valid.',
            );
            expect(r.finished()).toEqual([]);
            expect(r.open()).toEqual(['Which AI do you use?', 'Paste your key']);
            expect(startButton(r)).toBeUndefined();
        },
    );

    it('SETTINGS-834: a check that could not be made says so and lets the setup go on', async () => {
        const fetchFn = refusing(403, 'This key may not list models.');
        const r = setup(gemini(), fetchFn);
        await flush();
        expect(r.finished()).toContain('Key: Saved, not checked');
        expect(r.text()).toContain('This key may not list models.');
        expect(r.open()).toEqual([MODEL, LIMIT]);
        fetchFn.mockImplementation(listing(GEMINI));
        r.click(r.button('Check again'));
        await flush();
        expect(r.finished()).toContain('Key: Key works');
    });

    it("SETTINGS-834: OpenRouter lists its models to anyone, so the key's own usage answers for it", async () => {
        const fetchFn = vi.fn<FetchFn>(url =>
            Promise.resolve(
                urlOf(url).endsWith('/key')
                    ? Response.json({ error: { message: 'No auth.' } }, { status: 401 })
                    : Response.json({ data: [{ id: 'x/y' }] }),
            ),
        );
        const r = setup({ ...settingsForKind('openrouter', HOST), apiKey: 'bad' }, fetchFn);
        await flush();
        expect(r.container.querySelector('.ai-check.is-error')?.textContent).toBe('No auth.');
        expect(r.finished()).toEqual([]);
    });
});

describe('the model (SETTINGS-835)', () => {
    it('SETTINGS-835: two suggestions with the approved words, the second picked for a device with none', async () => {
        const r = setup(gemini(), listing(GEMINI));
        await flush();
        expect(r.rows(MODEL)).toEqual(['Gemini 3.5 Flash-Lite', 'Gemini 3.8 Flash']);
        expect(r.rowLines(MODEL)).toEqual([
            'Quick. Can get puzzles wrong',
            'Better answers, slower',
        ]);
        expect(r.marked(MODEL)).toBe(FLASH);
        expect(lastSaved(r)?.model).toBe(FLASH);
    });

    it('SETTINGS-835: never suggests a model the list lacks', async () => {
        const r = setup(gemini(), listing([`models/${LITE}`, 'models/gemini-4-neon']));
        await flush();
        expect(r.rows(MODEL)).toEqual(['Gemini 3.5 Flash-Lite']);
        expect(lastSaved(r)?.model).toBe(LITE);
    });

    it('SETTINGS-835: another type says what 100 questions cost, and nothing of quality', async () => {
        const r = setup(
            { ...settingsForKind('anthropic', HOST), apiKey: 'k', model: '' },
            listing(['claude-haiku-5-5', 'claude-sonnet-5-5']),
        );
        await flush();
        expect(r.rows(MODEL)).toEqual(['Claude Haiku 5.5', 'Claude Sonnet 5.5']);
        for (const line of r.rowLines(MODEL))
            expect(line).toMatch(/^About \$\d+\.\d\d for 100 questions$/);
    });

    it('SETTINGS-835: a chosen model has its own row, which says when the list lacks it', async () => {
        const r = setup(gemini({ model: 'gemini-old' }), listing(GEMINI));
        await flush();
        expect(r.rows(MODEL)).toEqual(['Gemini 3.5 Flash-Lite', 'Gemini 3.8 Flash', 'gemini-old']);
        expect(r.rowLines(MODEL).at(-1)).toBe("Not in Google's list now");
        expect(r.marked(MODEL)).toBe('gemini-old');
        r.unmount();
        const listed = setup(gemini({ model: 'gemini-4-neon' }), listing(GEMINI));
        await flush();
        expect(listed.rowLines(MODEL).at(-1)).toBe('');
    });

    it('SETTINGS-835: Show all models lists every one, narrowed by what is typed', async () => {
        const r = setup(gemini(), listing(GEMINI));
        await flush();
        r.click(r.button('Show all models'));
        expect(r.rows(MODEL)).toEqual([LITE, FLASH, 'gemini-4-neon']);
        const find = r.container.querySelector<HTMLInputElement>('[aria-label="Find a model"]');
        type(find, ' NEON');
        expect(r.rows(MODEL)).toEqual(['gemini-4-neon']);
        type(find, 'gpt');
        expect(r.text()).toContain('No model has that in its name.');
        type(find, 'neon');
        pick(r.container, 'gemini-4-neon');
        expect(lastSaved(r)?.model).toBe('gemini-4-neon');
        expect(r.rows(MODEL)).toHaveLength(3);
        expect(r.button('Show all models')).toBeDefined();
    });
});

describe('the most it may use in a day (SETTINGS-836)', () => {
    const at = async (settings: LlmSettings, ids = GEMINI) => {
        const r = setup(settings, listing(ids));
        await flush();
        return r;
    };

    it('SETTINGS-836, SETTINGS-34: three rows with their cost, none marked and no limit saved', async () => {
        const r = await at(gemini({ model: FLASH }));
        expect(r.rows(LIMIT)).toEqual([
            'About 50 questions',
            'About 200 questions',
            'Set my own limit',
        ]);
        expect(r.rowLines(LIMIT)).toEqual(['Up to about $0.15', 'Up to about $0.59', '']);
        expect(r.marked(LIMIT)).toBeNull();
        expect(r.onChange).not.toHaveBeenCalled();
    });

    it('SETTINGS-836: a row saves its tokens and keeps the monthly limit', async () => {
        const r = await at(gemini({ model: FLASH }));
        pick(r.container, 'twoHundred');
        expect(lastSaved(r)?.tokensPerDay).toBe(TWO_HUNDRED);
        r.unmount();
        const monthly = await at(gemini({ model: FLASH, tokensPerMonth: 5_000_000 }));
        monthly.change('Monthly limit');
        pick(monthly.container, 'fifty');
        expect(lastSaved(monthly)).toMatchObject({
            tokensPerDay: FIFTY,
            tokensPerMonth: 5_000_000,
        });
        expect(monthly.finished()).toContain(
            'Daily limit: About 50 questions, and 5,000,000 tokens a month',
        );
    });

    it('SETTINGS-836: a model with no known price shows no dollars', async () => {
        const r = await at(gemini({ model: 'gemini-old' }));
        expect(r.rowLines(LIMIT)).toEqual(['', '', '']);
        expect(r.group(LIMIT)?.textContent).not.toContain('$');
    });

    it('SETTINGS-836, SETTINGS-34: "Set my own limit" keeps nothing from a row an arrow key passed', async () => {
        const r = await at(gemini({ model: FLASH }));
        document.body.append(r.container);
        const first = r.group(LIMIT)?.querySelector('input');
        act(() => first?.focus());
        press(first, 'ArrowDown');
        expect(lastSaved(r)?.tokensPerDay).toBe(TWO_HUNDRED);
        expect(r.open()).toContain(LIMIT);
        press(document.activeElement, 'ArrowDown');
        expect(r.marked(LIMIT)).toBe('own');
        expect(lastSaved(r)?.tokensPerDay).toBeUndefined();
        expect(r.field('Daily limit (tokens)')?.value).toBe('');
        expect(startButton(r)?.disabled).toBe(true);
    });
});

describe('steps that finish and open again (SETTINGS-837, 838)', () => {
    it('SETTINGS-837: nothing set: the AI and the key, and nothing after them', () => {
        const r = setup(gemini({ apiKey: '' }));
        expect(r.open()).toEqual(['Which AI do you use?', 'Paste your key']);
        expect(startButton(r)).toBeUndefined();
    });

    it('SETTINGS-837: the model and the limit stay open together until both are chosen', async () => {
        const r = setup(gemini(), listing(GEMINI));
        await flush();
        expect(r.open()).toEqual([MODEL, LIMIT]);
        pick(r.container, LITE);
        expect(r.open()).toEqual([MODEL, LIMIT]);
        pick(r.container, 'fifty');
        expect(r.finished()).toEqual([
            'AI: Google Gemini',
            'Key: Key works',
            'Model: Gemini 3.5 Flash-Lite',
            'Daily limit: About 50 questions',
        ]);
    });

    it('SETTINGS-837: a device set up before opens finished, while its key is still being checked and after', async () => {
        const r = setup(ready, listing(GEMINI));
        expect(r.open()).toEqual([]);
        expect(r.finished()).toContain('Key: Checking…');
        await flush();
        expect(r.finished()).toEqual([
            'AI: Google Gemini',
            'Key: Key works',
            'Model: Gemini 3.8 Flash',
            'Daily limit: About 50 questions',
        ]);
        expect(r.onChange).not.toHaveBeenCalled();
    });

    it('SETTINGS-837: Change opens one step; a tap on the row already marked, or Done, closes it', async () => {
        const r = setup(ready, listing(GEMINI));
        await flush();
        r.change('Model');
        expect(r.open()).toEqual([MODEL]);
        pick(r.container, FLASH);
        expect(r.open()).toEqual([]);
        r.change('Daily limit');
        r.click(r.button('Done'));
        expect(r.open()).toEqual([]);
        expect(r.onChange).not.toHaveBeenCalled();
    });

    it('SETTINGS-837: a limit being typed keeps its step open until Enter', async () => {
        const r = setup(gemini({ model: FLASH }), listing(GEMINI));
        await flush();
        pick(r.container, 'own');
        type(r.field('Daily limit (tokens)'), '1');
        type(r.field('Daily limit (tokens)'), '12000');
        expect(r.open()).toEqual([LIMIT]);
        press(r.field('Daily limit (tokens)'), 'Enter');
        expect(r.finished()).toContain('Daily limit: 12,000 tokens');
    });

    it('SETTINGS-837: a new key pasted over an old one closes its step once it works', async () => {
        const r = setup(ready, listing(GEMINI));
        await flush();
        r.change('Key');
        type(r.field('API key'), 'AIza-another');
        expect(r.open()).toEqual(['Which AI do you use?', 'Paste your key']);
        await flush();
        expect(r.finished()).toContain('Key: Key works');
        expect(r.open()).toEqual([]);
    });

    it('SETTINGS-837: an optional key being typed is not closed over by the server answering without it', async () => {
        const r = setup(
            { ...settingsForKind('openai-compatible', HOST), baseUrl: `http://${HOST}:9/v1` },
            listing(['m']),
        );
        document.body.append(r.container);
        r.change('Server');
        act(() => r.field('API key (optional)')?.focus());
        await flush();
        expect(r.field('API key (optional)')).not.toBeNull();
        r.click(r.button('Done'));
        expect(r.finished()).toContain('Server: Connected');
    });

    it('SETTINGS-838: when its step closes the focus goes to the next open one, then to Start chatting', async () => {
        const r = setup(gemini({ apiKey: '' }), listing(GEMINI));
        document.body.append(r.container);
        const key = r.field('API key');
        act(() => key?.focus());
        type(key, KEY);
        await flush();
        expect(document.activeElement).toBe(r.group(MODEL)?.querySelector('input:checked'));
        const limit = r.group(LIMIT)?.querySelector('input');
        act(() => limit?.focus());
        press(limit, 'Enter');
        expect(r.open()).toEqual([]);
        expect(document.activeElement).toBe(startButton(r));
    });

    it('SETTINGS-838: a focus outside the setup is left where it is', async () => {
        const r = setup(gemini({ apiKey: '' }), listing(GEMINI));
        const elsewhere = document.createElement('button');
        document.body.append(r.container, elsewhere);
        type(r.field('API key'), KEY);
        elsewhere.focus();
        await flush();
        expect(r.finished()).toContain('Key: Key works');
        expect(document.activeElement).toBe(elsewhere);
    });
});

describe('Start chatting (SETTINGS-841)', () => {
    it('SETTINGS-841: dim until every step is finished, then opens Chat', async () => {
        const onStartChat = vi.fn();
        const r = setup(gemini(), listing(GEMINI), { onStartChat });
        await flush();
        expect(startButton(r)?.disabled).toBe(true);
        pick(r.container, 'fifty');
        expect(startButton(r)?.disabled).toBe(false);
        r.click(startButton(r));
        expect(onStartChat).toHaveBeenCalledOnce();
    });

    it('SETTINGS-841: says Chat opens once a game is running, only while none is', async () => {
        const WORDS = 'Chat opens once a game is running.';
        const idle = setup(ready, noFetch(), { isGameRunning: false });
        expect(idle.text()).toContain(WORDS);
        expect(setup(ready, noFetch()).text()).not.toContain(WORDS);
        await flush();
    });
});

describe('a busy model in Settings (SETTINGS-840)', () => {
    const busyThenFine = () => {
        const replies = [
            new Response('{"error":{"message":"overloaded"}}', { status: 503 }),
            new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n'),
        ];
        return listing(GEMINI, () => replies.shift() ?? new Response('{}'));
    };
    const modelsAsked = (fetchFn: ReturnType<typeof listing>) =>
        fetchFn.mock.calls.flatMap(c => {
            const body = c[1]?.body;
            return typeof body === 'string' ? [(JSON.parse(body) as { model: string }).model] : [];
        });
    const askTest = async (r: Section) => {
        await flush();
        r.click(r.button(TEST));
        await flush();
    };

    it('SETTINGS-840: says who is busy and that the key is fine; the other suggestion is used and asked', async () => {
        const fetchFn = busyThenFine();
        const r = setup(ready, fetchFn);
        await askTest(r);
        const card = r.container.querySelector('.ai-busy');
        expect([...(card?.children ?? [])].map(c => c.textContent)).toEqual([
            'Gemini 3.8 Flash is busy',
            'Google is turning requests away for now. Your key is fine.',
            'Use 3.5 Flash-Lite for now',
            'Try again',
        ]);
        r.click(r.button('Use 3.5 Flash-Lite for now'));
        await flush();
        expect(lastSaved(r)?.model).toBe(LITE);
        expect(modelsAsked(fetchFn)).toEqual([FLASH, LITE]);
        expect(r.container.querySelector('.ai-busy')).toBeNull();
        expect(r.text()).toContain('Connected');
    });

    it('SETTINGS-840: Try again asks the same model', async () => {
        const fetchFn = busyThenFine();
        const r = setup(ready, fetchFn);
        await askTest(r);
        r.click(r.button('Try again'));
        await flush();
        expect(modelsAsked(fetchFn)).toEqual([FLASH, FLASH]);
        expect(r.onChange).not.toHaveBeenCalled();
    });

    it("SETTINGS-840: a 429 keeps the provider's words and is not called busy", async () => {
        const fetchFn = listing(
            GEMINI,
            () => new Response('{"error":{"message":"You used your quota."}}', { status: 429 }),
        );
        const r = setup(ready, fetchFn);
        await askTest(r);
        expect(r.container.querySelector('.ai-busy')).toBeNull();
        expect(r.container.querySelector('.ai-test-result')?.textContent).toBe(
            'You used your quota.',
        );
    });
});

describe('every type can be set up (SETTINGS-837)', () => {
    it.each<[AiKind, string]>([
        ['litellm', 'Key: Key works'],
        ['local', 'Server: Connected'],
        ['openai-compatible', 'Server: Connected'],
        ['openai', 'Key: Key works'],
    ])('SETTINGS-837: %s finishes as "%s"', async (kind, line) => {
        const r = setup(
            {
                ...settingsForKind(kind, HOST),
                ...(kind === 'openai' ? {} : { baseUrl: `http://${HOST}:9/v1` }),
                apiKey: 'k',
            },
            listing(['m']),
        );
        await flush();
        expect(r.finished()).toContain(line);
    });
});
