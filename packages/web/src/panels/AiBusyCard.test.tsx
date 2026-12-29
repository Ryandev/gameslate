import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { settingsForKind, type AiKind, type LlmSettings } from '../ai/ai-settings.js';
import type { FetchFn } from '../ai/llm-stream.js';
import { listing, urlOf } from '../testing/aiSection.js';
import { render } from '../testing/render.js';
import { ChatBusy } from './AiBusyCard.js';

const FLASH = 'gemini-3.8-flash';
const LITE = 'gemini-3.5-flash-lite';
const USE = 'Use 3.5 Flash-Lite for now';
const saved: LlmSettings = {
    ...settingsForKind('gemini', 'gamingpc.local'),
    apiKey: 'a-made-up-key',
    model: FLASH,
    tokensPerDay: 1000,
};

async function show(
    fetchFn: FetchFn,
    model = FLASH,
    settings = saved,
    kind: AiKind = settings.kind,
) {
    const onChangeSettings = vi.fn();
    const askAgain = vi.fn();
    const r = render(
        <ChatBusy
            busy={{ kind, model, why: 'turned-away' }}
            settings={settings}
            onChangeSettings={onChangeSettings}
            askAgain={askAgain}
            fetchFn={fetchFn}
        />,
    );
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return { r, onChangeSettings, askAgain };
}

describe('the busy card in Chat (SETTINGS-840)', () => {
    it('SETTINGS-840: switches the model and asks again with it, after the free list alone', async () => {
        const fetchFn = listing([FLASH, LITE]);
        const { r, onChangeSettings, askAgain } = await show(fetchFn);
        expect(fetchFn.mock.calls.map(c => new URL(urlOf(c[0])).pathname)).toEqual([
            '/v1beta/openai/models',
        ]);
        r.click(r.button(USE));
        expect(onChangeSettings).toHaveBeenCalledWith({ ...saved, model: LITE });
        expect(askAgain).toHaveBeenCalledWith(LITE);
    });

    it('SETTINGS-840: Try again asks as before and changes nothing', async () => {
        const { r, onChangeSettings, askAgain } = await show(listing([FLASH, LITE]));
        r.click(r.button('Try again'));
        expect(askAgain).toHaveBeenCalledWith();
        expect(onChangeSettings).not.toHaveBeenCalled();
    });

    it('SETTINGS-840: a busy fast model offers the chosen one, for this question', async () => {
        const claude: LlmSettings = {
            ...settingsForKind('anthropic', 'gamingpc.local'),
            apiKey: 'k',
            model: 'claude-sonnet-5-5',
            tokensPerDay: 1000,
        };
        const { r, onChangeSettings, askAgain } = await show(
            listing(['claude-sonnet-5-5']),
            'claude-haiku-4-5',
            claude,
        );
        r.click(r.button('Use Sonnet 5.5 for now'));
        expect(askAgain).toHaveBeenCalledWith('claude-sonnet-5-5');
        expect(onChangeSettings).not.toHaveBeenCalled();
    });

    it.each([USE, 'Try again'])(
        'SETTINGS-838: "%s" hands the focus to the conversation before the card goes',
        async name => {
            const { r } = await show(listing([FLASH, LITE]));
            const feed = document.createElement('div');
            feed.className = 'chat-feed';
            feed.tabIndex = -1;
            feed.append(r.container);
            document.body.append(feed);
            r.button(name)?.focus();
            r.click(r.button(name));
            expect(document.activeElement).toBe(feed);
            feed.remove();
        },
    );

    it.each([
        ['the list lacks it', listing([FLASH]), FLASH, saved],
        ['there is no list', () => Promise.reject(new Error('offline')), FLASH, saved],
        ['the busy model is not the chosen one', listing([FLASH, LITE]), 'other', saved],
        [
            'the settings are for another AI now',
            listing([FLASH, LITE]),
            FLASH,
            { ...settingsForKind('openai', 'gamingpc.local'), apiKey: 'k' },
            'gemini',
        ],
    ] as Array<[string, FetchFn, string, LlmSettings, AiKind?]>)(
        'SETTINGS-840: offers no other model when %s',
        async (...[, fetchFn, model, settings, kind]) => {
            const { r } = await show(fetchFn, model, settings, kind);
            expect(r.button(/^Use /)).toBeUndefined();
            expect(r.button('Try again')).toBeDefined();
        },
    );
});
