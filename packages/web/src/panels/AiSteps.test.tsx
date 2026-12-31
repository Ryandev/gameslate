import { guardNotNull } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AI_KIND_INFO, settingsForKind, type AiKind, type LlmSettings } from '../ai/ai-settings.js';
import type { FetchFn } from '../ai/llm-stream.js';
import {
    blur,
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

/* Settings → Chat AI as four steps (SETTINGS-835 to 842). */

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

describe('the key is checked by itself (SETTINGS-842)', () => {
    const refusing = (status: number, message: string) =>
        vi.fn<FetchFn>(() => Promise.resolve(Response.json({ error: { message } }, { status })));

    it('SETTINGS-842: a pasted key is checked with the free model list alone, and its step closes', async () => {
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
    ] as const)("SETTINGS-842: %s links to the provider's own key page", (kind, words, url) => {
        const link = setup(settingsForKind(kind, HOST)).container.querySelector('a.ai-link');
        expect([link?.textContent, link?.getAttribute('href')]).toEqual([words, url]);
        expect(link?.getAttribute('rel')).toBe('noreferrer');
    });

    it.each([400, 401])(
        "SETTINGS-842: a key refused with %d keeps the step open with the provider's words",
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

    it('SETTINGS-842: a check that could not be made says so and lets the setup go on', async () => {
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

    it('SETTINGS-842: a key half typed when its check fails keeps its step, and the rest of it lands there', async () => {
        const r = setup(gemini({ apiKey: '' }), refusing(403, 'This key may not list models.'));
        document.body.append(r.container);
        const key = r.field('API key');
        act(() => key?.focus());
        type(key, 'AIza-a-made');
        await flush();
        expect(r.open()).toEqual(['Which AI do you use?', 'Paste your key']);
        expect(document.activeElement).toBe(key);
        expect(r.container.querySelector('.ai-check')?.textContent).toBe(
            'This key may not list models.',
        );
        expect(startButton(r)).toBeUndefined();
        type(key, KEY);
        await flush();
        expect(lastSaved(r)).toMatchObject({ apiKey: KEY, model: '' });
        expect(r.text()).not.toContain('a-made');
        press(key, 'Enter');
        expect(r.finished()).toContain('Key: Saved, not checked');
        expect(r.open()).toEqual([MODEL, LIMIT]);
    });

    it('SETTINGS-842: Done goes on with a key that could not be checked; a letter more opens the question again', async () => {
        const r = setup(gemini({ apiKey: '' }), noFetch());
        type(r.field('API key'), KEY);
        expect(r.button('Done')).toBeUndefined();
        await flush();
        r.click(r.button('Done'));
        expect(r.finished()).toContain('Key: Saved, not checked');
        r.change('Key');
        type(r.field('API key'), `${KEY}2`);
        await flush();
        expect(r.open()).toContain('Paste your key');
        expect(r.finished()).toEqual([]);
    });

    it('SETTINGS-842: a letter typed and taken back leaves the step open', async () => {
        const r = setup(ready, listing(GEMINI));
        await flush();
        r.change('Key');
        type(r.field('API key'), `${KEY}2`);
        type(r.field('API key'), KEY);
        expect(r.open()).toContain('Paste your key');
    });

    it.each(['litellm', 'local', 'openai-compatible'] as const)(
        'SETTINGS-842: %s keeps its address open while nothing answers there, until Done',
        async kind => {
            const r = setup(gemini({ apiKey: '' }), noFetch());
            pick(r.container, kind);
            if (kind === 'openai-compatible') {
                type(r.field('Address'), `http://${HOST}:9/v1`);
                blur(r.field('Address'));
            }
            if (AI_KIND_INFO[kind].key === 'required') type(r.field('Virtual key'), 'k');
            await flush();
            expect(r.field('Address')).not.toBeNull();
            expect(r.container.querySelector('.ai-check')?.textContent).toContain('no network');
            expect(startButton(r)).toBeUndefined();
            r.click(r.button('Done'));
            expect(r.field('Address')).toBeNull();
            expect(r.finished()[1]).toMatch(/: Saved, not checked$/);
        },
    );

    it.each([
        ['answers', listing(['m']), true],
        ['does not answer', noFetch(), false],
    ] as const)(
        'SETTINGS-842: the tap on Done that leaves the address counts, when the new server %s',
        async (_what, fetchFn, answers) => {
            const r = setup(settingsForKind('local', HOST), fetchFn);
            await flush();
            r.change('Server');
            type(r.field('Address'), 'http://box.lan:11434/v1');
            const done = r.button('Done');
            expect(done).toBeDefined();
            /* the field loses the focus before the click lands */
            act(() => r.field('Address')?.focus());
            blur(r.field('Address'));
            expect(r.button('Done')).toBe(done);
            r.click(done);
            await flush();
            /* nobody has seen yet why the new address doesn't answer, so that stays open */
            expect(r.finished().includes('Server: Connected')).toBe(answers);
            expect(r.field('Address') === null).toBe(answers);
        },
    );

    it('SETTINGS-842: Done is not there for another AI until its own check has answered', async () => {
        const r = setup(gemini({ apiKey: '' }), noFetch());
        type(r.field('API key'), KEY);
        await flush();
        expect(r.button('Done')).toBeDefined();
        /* it needs no key, so its check starts at once */
        pick(r.container, 'local');
        expect(r.button('Done')).toBeUndefined();
        await flush();
        expect(r.button('Done')).toBeDefined();
    });

    it('SETTINGS-842: a server that answers later closes its address by itself', async () => {
        const fetchFn = noFetch();
        const r = setup(gemini({ apiKey: '' }), fetchFn);
        pick(r.container, 'local');
        await flush();
        expect(r.field('Address')).not.toBeNull();
        fetchFn.mockImplementation(listing(['m']));
        r.click(r.button('Check again'));
        await flush();
        expect(r.finished()).toContain('Server: Connected');
    });

    it("SETTINGS-842, SETTINGS-25: another AI's key is refused with the right one named, and nothing is sent", async () => {
        const fetchFn = listing(['m']);
        const r = setup(settingsForKind('openai', HOST), fetchFn);
        type(r.field('API key'), KEY);
        await flush();
        expect(r.container.querySelector('.ai-check.is-error')?.textContent).toBe(
            'This looks like a Google key: pick Google Gemini above.',
        );
        expect(r.finished()).toEqual([]);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('SETTINGS-842: OpenRouter\'s list without an answer about the key is not "Key works"', async () => {
        const fetchFn = vi.fn<FetchFn>(url =>
            Promise.resolve(
                urlOf(url).endsWith('/key')
                    ? Response.json({ error: { message: 'Down.' } }, { status: 500 })
                    : Response.json({ data: [{ id: 'x/y' }] }),
            ),
        );
        const r = setup(
            { ...settingsForKind('openrouter', HOST), apiKey: 'k', model: 'x/y' },
            fetchFn,
        );
        await flush();
        expect(r.finished()).toContain('Key: Saved, not checked');
        expect(r.text()).toContain('Down.');
        expect(r.button('Check again')).toBeDefined();
        /* the models are still there to pick from */
        expect(r.finished()).not.toContain('Key: Key works');
        expect(r.rows(MODEL)).toEqual(['x/y']);
    });

    it.each([
        ['Key', 'API key', ready],
        ['Server', 'Address', { ...settingsForKind('local', HOST), model: 'm' }],
    ] as const)(
        'SETTINGS-842: Enter in the field closes a %s step opened with Change',
        async (step, field, settings) => {
            const r = setup(settings, listing([...GEMINI, 'm']));
            await flush();
            r.change(step);
            expect(r.field(field)).not.toBeNull();
            press(r.field(field), 'Enter');
            expect(r.open()).toEqual([]);
        },
    );

    it("SETTINGS-842: OpenRouter lists its models to anyone, so the key's own usage answers for it", async () => {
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
            listing(['claude-haiku-5-5', 'claude-sonnet-5-6']),
        );
        await flush();
        expect(r.rows(MODEL)).toEqual(['Claude Haiku 5.5', 'Claude Sonnet 5.6']);
        for (const line of r.rowLines(MODEL))
            expect(line).toMatch(/^About \$\d+\.\d\d for 100 questions$/);
        /* its thinking is in it: 1,024 tokens more a question (SETTINGS-850) */
        expect(r.rowLines(MODEL)[1]).toBe('About $1.80 for 100 questions');
    });

    it('SETTINGS-850: a model saved before keeps its step finished and its row, whatever is suggested now', async () => {
        const claude = { ...settingsForKind('anthropic', HOST), apiKey: 'k', tokensPerDay: FIFTY };
        const r = setup(
            { ...claude, model: 'claude-sonnet-5-5' },
            listing(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-6']),
        );
        await flush();
        expect(r.open()).toEqual([]);
        expect(r.onChange).not.toHaveBeenCalled();
        r.change('Model');
        expect(r.marked(MODEL)).toBe('claude-sonnet-5-5');
    });

    it('SETTINGS-836, SETTINGS-850: a limit is so many questions of the chosen model, and never changes with it', async () => {
        const claude = { ...settingsForKind('anthropic', HOST), apiKey: 'k' };
        const r = setup(
            { ...claude, model: 'claude-sonnet-5-6' },
            listing(['claude-haiku-5-5', 'claude-sonnet-5-6']),
        );
        await flush();
        pick(r.container, 'fifty');
        expect(lastSaved(r)?.tokensPerDay).toBe(206_200);
        expect(r.finished()).toContain('Daily limit: About 50 questions');
        r.change('Model');
        pick(r.container, 'claude-haiku-5-5');
        expect(lastSaved(r)).toMatchObject({ model: 'claude-haiku-5-5', tokensPerDay: 206_200 });
        expect(r.finished()).toContain('Daily limit: 206,200 tokens');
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

    it.each([
        ['openrouter', ['x/y', 'x/z'], "Not in OpenRouter's list now"],
        ['litellm', ['x/y', 'x/z'], "Not in your AI server's list now"],
        ['anthropic', ['claude-opus-5-5'], "Not in Anthropic's list now"],
    ] as const)(
        'SETTINGS-835: %s listing no suggestion keeps a row for a chosen model the list lacks',
        async (kind, ids, says) => {
            const r = setup(
                { ...settingsForKind(kind, HOST), apiKey: 'k', model: 'gone' },
                listing([...ids]),
            );
            await flush();
            expect(r.rows(MODEL)).toEqual(['gone', ...ids]);
            expect(r.rowLines(MODEL)).toEqual([says, ...ids.map(() => '')]);
            expect(r.marked(MODEL)).toBe('gone');
        },
    );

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

    it('SETTINGS-836, SETTINGS-37: with Fast AI responses on, a row costs the dearer of the two models', async () => {
        const lines = async (model: string, fastMode: boolean) => {
            const r = setup(
                { ...settingsForKind('anthropic', HOST), apiKey: 'k', model },
                listing(['claude-haiku-5-5', 'claude-sonnet-5-5']),
                { chatOptions: { hintTier: 2, drawMapTrails: true, fastMode } },
            );
            await flush();
            return r.rowLines(LIMIT)[1];
        };
        expect(await lines('claude-haiku-5-5', false)).toBe('Up to about $0.08');
        expect(await lines('claude-haiku-5-5', true)).toBe('Up to about $0.08');
        /* a dearer fast model than Mabel's own, so the other way round is seen too */
        const { anthropic } = AI_KIND_INFO;
        const { fastModel } = anthropic;
        guardNotNull(fastModel, 'Anthropic has no fast model');
        onTestFinished(() => void (anthropic.fastModel = fastModel));
        anthropic.fastModel = 'claude-haiku-4-5';
        expect(await lines('claude-haiku-5-5', true)).toBe('Up to about $0.78');
        expect(await lines('claude-sonnet-5-5', false)).toBe('Up to about $1.56');
        expect(await lines('claude-sonnet-5-5', true)).toBe('Up to about $1.56');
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

    it.each(['a row', 'the own-limit field'])(
        'SETTINGS-838: Enter on %s is used there: the browser presses nothing else with it',
        async where => {
            const r = setup(ready, listing(GEMINI));
            document.body.append(r.container);
            await flush();
            r.change('Daily limit');
            if (where !== 'a row') pick(r.container, 'own');
            const el =
                where === 'a row'
                    ? r.group(LIMIT)?.querySelector<HTMLInputElement>('input:checked')
                    : r.field('Daily limit (tokens)');
            const enter = new KeyboardEvent('keydown', {
                key: 'Enter',
                bubbles: true,
                cancelable: true,
            });
            act(() => el?.focus());
            act(() => void el?.dispatchEvent(enter));
            expect(r.open()).toEqual([]);
            expect(enter.defaultPrevented).toBe(true);
        },
    );

    it('SETTINGS-838: a second press on what the setup has just focused does nothing for 300 ms', async () => {
        const onStartChat = vi.fn();
        const r = setup(ready, listing(GEMINI), { onStartChat });
        document.body.append(r.container);
        await flush();
        r.change('Daily limit');
        const row = r.group(LIMIT)?.querySelector<HTMLInputElement>('input:checked');
        act(() => row?.focus());
        press(row, 'Enter');
        const start = startButton(r);
        expect(document.activeElement).toBe(start);
        /* a key or a controller clicks with no pointer */
        act(() => start?.click());
        await act(() => vi.advanceTimersByTimeAsync(299));
        act(() => start?.click());
        expect(onStartChat).not.toHaveBeenCalled();
        await act(() => vi.advanceTimersByTimeAsync(1));
        act(() => start?.click());
        expect(onStartChat).toHaveBeenCalledOnce();
    });

    it('SETTINGS-838: a finger on it at once is a press of its own', async () => {
        const onStartChat = vi.fn();
        const r = setup(ready, listing(GEMINI), { onStartChat });
        document.body.append(r.container);
        await flush();
        r.change('Daily limit');
        const row = r.group(LIMIT)?.querySelector<HTMLInputElement>('input:checked');
        act(() => row?.focus());
        press(row, 'Enter');
        const tap = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
        act(() => void startButton(r)?.dispatchEvent(tap));
        expect(onStartChat).toHaveBeenCalledOnce();
    });

    it('SETTINGS-838: Check again keeps the focus while it asks, then hands it on', async () => {
        const fetchFn = noFetch();
        const r = setup(gemini(), fetchFn);
        document.body.append(r.container);
        await flush();
        expect(r.open()).toEqual([MODEL, LIMIT]);
        const again = r.button('Check again');
        act(() => again?.focus());
        r.click(again);
        expect(document.activeElement).toBe(again);
        await flush();
        expect(document.activeElement).toBe(again);
        fetchFn.mockImplementation(listing(GEMINI));
        r.click(again);
        await flush();
        expect(document.activeElement).toBe(r.group(MODEL)?.querySelector('input:checked'));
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

    it('SETTINGS-868: with Chat hidden by the player, Start chatting and its line are not drawn', async () => {
        const hidden = setup(ready, noFetch(), { isGameRunning: false, chatTabHidden: true });
        expect(startButton(hidden)).toBeUndefined();
        expect(hidden.text()).not.toContain('Chat opens once a game is running.');
        /* the test question is still there: it is the only way left to save what was typed */
        expect(hidden.text()).toContain('Ask it a test question');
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

    it('SETTINGS-838, SETTINGS-840: the focus goes to the card, and back to Start chatting on Try again', async () => {
        const fetchFn = busyThenFine();
        const r = setup(ready, fetchFn);
        document.body.append(r.container);
        await flush();
        act(() => r.button(TEST)?.focus());
        r.click(r.button(TEST));
        /* a disabled button would drop the focus; a second tap still sends nothing */
        const asking = r.button('Asking…');
        expect(asking?.disabled).toBe(false);
        expect(asking?.getAttribute('aria-disabled')).toBe('true');
        r.click(asking);
        await flush();
        expect(modelsAsked(fetchFn)).toEqual([FLASH]);
        expect(document.activeElement).toBe(r.button('Use 3.5 Flash-Lite for now'));
        await flush();
        act(() => r.button('Try again')?.focus());
        r.click(r.button('Try again'));
        expect(document.activeElement).toBe(startButton(r));
        await flush();
        expect(document.activeElement).toBe(startButton(r));
    });

    it('SETTINGS-11: the test question is counted like a reply', async () => {
        const onReplyUsage = vi.fn();
        const fetchFn = listing(
            GEMINI,
            () =>
                new Response(
                    'data: {"choices":[{"delta":{"content":"OK"}}],"usage":{"prompt_tokens":9,"completion_tokens":1}}\n',
                ),
        );
        const r = setup(ready, fetchFn, { onReplyUsage });
        await askTest(r);
        expect(onReplyUsage).toHaveBeenCalledExactlyOnceWith(
            { inputTokens: 9, outputTokens: 1 },
            expect.objectContaining({ completed: true }),
        );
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
