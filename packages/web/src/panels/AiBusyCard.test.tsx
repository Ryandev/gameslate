import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { settingsForKind, type LlmSettings } from '../ai/ai-settings.js';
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

async function show(fetchFn: FetchFn, model = FLASH, settings = saved) {
    const onChangeSettings = vi.fn();
    const askAgain = vi.fn();
    const r = render(
        <ChatBusy
            busy={{ kind: 'gemini', model }}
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

    it.each([
        ['the list lacks it', listing([FLASH]), FLASH, saved],
        ['there is no list', () => Promise.reject(new Error('offline')), FLASH, saved],
        ['the busy model is not the chosen one', listing([FLASH, LITE]), 'other', saved],
        [
            'the settings are for another AI now',
            listing([FLASH, LITE]),
            FLASH,
            { ...settingsForKind('openai', 'gamingpc.local'), apiKey: 'k' },
        ],
    ] as Array<[string, FetchFn, string, LlmSettings]>)(
        'SETTINGS-840: offers no other model when %s',
        async (_why, fetchFn, model, settings) => {
            const { r } = await show(fetchFn, model, settings);
            expect(r.button(/^Use /)).toBeUndefined();
            expect(r.button('Try again')).toBeDefined();
        },
    );
});
