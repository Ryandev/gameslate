import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { usePlugins } from './usePlugins.js';

/* A PC that is busy (a map build, a PC page and a phone page): its answers are slow, and the page must
 * never ask again beside one that has not come (docs/specs/settings.md, SETTINGS-640 to 646). */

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

/* only the page's timers: React's own scheduling keeps running */
const FAKE = {
    toFake: [
        'setTimeout' as const,
        'clearTimeout' as const,
        'setInterval' as const,
        'clearInterval' as const,
    ],
};

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

interface SlowPc {
    /** the requests for the list that have been made */
    lists: () => number;
    posts: Array<{ url: string; init: RequestInit | undefined }>;
    /** answers the oldest list request not answered yet */
    answerList: () => Promise<void>;
    /** answers the oldest change not answered yet */
    answerPost: () => Promise<void>;
    /** from now on every request is answered at once, and those waiting are answered */
    answerAll: () => Promise<void>;
}

/* the module's one read going is shared by every test in the file: each test ends by answering
 * whatever its page left waiting */
let pc: SlowPc | undefined;

function slowPc(): SlowPc {
    let lists = 0;
    let quick = false;
    const listWaiting: Array<() => void> = [];
    const postWaiting: Array<() => void> = [];
    const posts: SlowPc['posts'] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            const isPost = init?.method === 'POST';
            if (isPost) posts.push({ url, init });
            else lists += 1;
            return new Promise<Response>(resolve => {
                const answer = () => resolve(json(isPost ? { ok: true } : empty));
                if (quick) answer();
                else (isPost ? postWaiting : listWaiting).push(answer);
            });
        }),
    );
    const settle = (waiting: Array<() => void>) =>
        act(async () => {
            waiting.shift()?.();
            await Promise.resolve();
        });
    pc = {
        lists: () => lists,
        posts,
        answerList: () => settle(listWaiting),
        answerPost: () => settle(postWaiting),
        answerAll: () =>
            act(async () => {
                quick = true;
                for (const answer of [...listWaiting, ...postWaiting]) answer();
                listWaiting.length = 0;
                postWaiting.length = 0;
                await Promise.resolve();
            }),
    };
    return pc;
}

const later = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

afterEach(async () => {
    await pc?.answerAll();
    await later(0);
    pc = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('usePlugins on a busy PC', () => {
    it('SETTINGS-640: asks for the list again only after the last answer, however slow', async () => {
        vi.useFakeTimers(FAKE);
        const busy = slowPc();
        const { unmount } = renderHook(() => usePlugins(true, false, 50));
        await later(0);
        expect(busy.lists()).toBe(1);
        await later(2000);
        expect(busy.lists()).toBe(1);
        await busy.answerList();
        await later(60);
        expect(busy.lists()).toBe(2);
        unmount();
    });

    it('SETTINGS-641: the same with the page’s own clock: no period passed in, a slow answer, one request', async () => {
        vi.useFakeTimers(FAKE);
        const busy = slowPc();
        const { unmount } = renderHook(() => usePlugins(true, false));
        await later(0);
        await later(60_000);
        expect(busy.lists()).toBe(1);
        unmount();
    });

    it('SETTINGS-640: two readers on one page share one request going', async () => {
        vi.useFakeTimers(FAKE);
        const busy = slowPc();
        const first = renderHook(() => usePlugins(true, false, 50));
        const second = renderHook(() => usePlugins(true, false, 50));
        await later(500);
        expect(busy.lists()).toBe(1);
        await busy.answerList();
        await later(0);
        expect(second.result.current.data).not.toBeNull();
        first.unmount();
        second.unmount();
    });

    it('SETTINGS-640: a change made while a read is going reads once after it, not beside it', async () => {
        vi.useFakeTimers(FAKE);
        const busy = slowPc();
        const { result, unmount } = renderHook(() => usePlugins(true, false, 60_000));
        await later(0);
        expect(busy.lists()).toBe(1);
        act(() => void result.current.blockGame('g', true));
        await busy.answerPost();
        await later(0);
        expect(busy.lists()).toBe(1);
        await busy.answerList();
        await later(0);
        expect(busy.lists()).toBe(2);
        unmount();
    });

    it('SETTINGS-645: a block being saved says so until the PC has answered', async () => {
        vi.useFakeTimers(FAKE);
        const busy = slowPc();
        const { result, unmount } = renderHook(() => usePlugins(true, false, 60_000));
        await later(0);
        await busy.answerList();
        expect(result.current.isSaving('game:g')).toBe(false);
        act(() => void result.current.blockGame('g', true));
        expect(result.current.isSaving('game:g')).toBe(true);
        expect(result.current.isSaving('game:other')).toBe(false);
        await busy.answerPost();
        await busy.answerAll();
        await later(0);
        expect(result.current.isSaving('game:g')).toBe(false);
        unmount();
    });

    it('SETTINGS-646: an answer is sent when pressed, and is let finish after the page is left', async () => {
        vi.useFakeTimers(FAKE);
        const busy = slowPc();
        const { result, unmount } = renderHook(() => usePlugins(true, false, 60_000));
        await later(0);
        await busy.answerList();
        act(() => void result.current.blockGame('g', true));
        expect(busy.posts).toHaveLength(1);
        expect(busy.posts[0]?.url).toBe('/api/plugins/block-game');
        expect(busy.posts[0]?.init?.keepalive).toBe(true);
        unmount();
        await busy.answerPost();
        await later(0);
        expect(busy.posts).toHaveLength(1);
    });
});
