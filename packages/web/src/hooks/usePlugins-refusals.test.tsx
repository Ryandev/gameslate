import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { pluginRefusals, usePlugins } from './usePlugins.js';

/* A refusal of a Block belongs to the page, not the screen that showed it (docs/specs/settings.md,
 * SETTINGS-680), on the Plugins page's list too. */

const empty = {
    plugins: [],
    job: null,
    hidden: [],
    known: [],
    refused: [],
    installError: null,
    switchesProblem: null,
    foldersError: null,
    blocks: { problem: null, games: [], folders: [] },
    reading: [],
};
const FAKE = {
    toFake: ['setTimeout' as const, 'clearTimeout' as const, 'setInterval' as const],
};
let answers: Array<() => void> = [];

function pc(refuse: (body: string) => boolean) {
    answers = [];
    pluginRefusals.forgetAll();
    vi.stubGlobal(
        'fetch',
        vi.fn(
            (_url: string, init?: RequestInit) =>
                new Promise<Response>(resolve => {
                    const body = typeof init?.body === 'string' ? init.body : '';
                    const post = init?.method === 'POST' && !body.includes('{}');
                    const answer = () =>
                        resolve(
                            post && refuse(body)
                                ? new Response(JSON.stringify({ error: 'that is not allowed' }), {
                                      status: 409,
                                  })
                                : new Response(JSON.stringify(post ? {} : empty)),
                        );
                    if (post) answers.push(answer);
                    else answer();
                }),
        ),
    );
}
const later = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
const answerNext = () =>
    act(async () => {
        answers.shift()?.();
        await vi.advanceTimersByTimeAsync(0);
    });

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('what the Plugins page keeps across leaving it', () => {
    it('SETTINGS-680: a Block refused after the page was left is said when the page returns', async () => {
        vi.useFakeTimers(FAKE);
        pc(body => body.includes('oot'));
        const first = renderHook(() => usePlugins(true, false));
        await later(0);
        act(() => void first.result.current.blockGame('oot', true));
        first.unmount();
        await answerNext();
        const back = renderHook(() => usePlugins(true, false));
        await later(0);
        expect(back.result.current.error).toContain('that is not allowed');
        back.unmount();
    });

    it('SETTINGS-680: another control’s success does not clear a refusal; its own does', async () => {
        vi.useFakeTimers(FAKE);
        let refuseOot = true;
        pc(body => refuseOot && body.includes('oot'));
        const { result, unmount } = renderHook(() => usePlugins(true, false));
        await later(0);
        act(() => void result.current.blockGame('oot', true));
        await answerNext();
        expect(result.current.error).toContain('that is not allowed');
        act(() => void result.current.blockGame('mm', true));
        await answerNext();
        expect(result.current.error).toContain('that is not allowed');
        refuseOot = false;
        act(() => void result.current.blockGame('oot', true));
        await answerNext();
        expect(result.current.error).toBeNull();
        unmount();
    });

    it('SETTINGS-680: a refused auto-update On is cleared by Off succeeding, and a refused update by another build', async () => {
        vi.useFakeTimers(FAKE);
        pc(body => body.includes('"on":true') || body.includes('aaa'));
        const { result, unmount } = renderHook(() => usePlugins(true, false));
        await later(0);
        act(() => void result.current.setAutoUpdate('oot', true));
        await answerNext();
        expect(result.current.error).toContain('that is not allowed');
        act(() => void result.current.setAutoUpdate('oot', false));
        await answerNext();
        expect(result.current.error).toBeNull();
        act(() => void result.current.update('oot', 'aaa'));
        await answerNext();
        expect(result.current.error).toContain('that is not allowed');
        act(() => void result.current.update('oot', 'bbb'));
        await answerNext();
        expect(result.current.error).toBeNull();
        unmount();
    });
});
