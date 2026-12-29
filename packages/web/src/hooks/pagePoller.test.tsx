import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { usePermissions } from './usePermissions.js';
import { polledRead } from './pagePoller.js';
import { usePlugins } from './usePlugins.js';
import { setReadTimeoutForTest } from './readTimeout.js';

/* One poller for the page, and a read that never answers (docs/specs/settings.md, SETTINGS-647,
 * SETTINGS-648). */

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
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const FAKE = {
    toFake: ['setTimeout' as const, 'clearTimeout' as const, 'setInterval' as const],
};
const later = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('the page’s one poller', () => {
    it('SETTINGS-647: four readers mounted out of step, answers taking 200 ms, ask the PC as one reader does', async () => {
        vi.useFakeTimers(FAKE);
        let lists = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                if (url === '/api/plugins') lists += 1;
                return new Promise<Response>(resolve => {
                    setTimeout(() => resolve(json(empty)), 200);
                });
            }),
        );
        const readers = [];
        for (let i = 0; i < 4; i += 1) {
            readers.push(renderHook(() => usePlugins(true, false, 1000)));
            await later(240);
        }
        const before = lists;
        await later(60_000);
        /* one reader alone asks every 1.2 s: 50 a minute; four on their own clocks asked 200 */
        expect(lists - before).toBeLessThanOrEqual(52);
        expect(readers[3]?.result.current.data).not.toBeNull();
        for (const r of readers) r.unmount();
    });

    it('SETTINGS-647: a reader that mounts later is handed the answer held, with no request of its own', async () => {
        vi.useFakeTimers(FAKE);
        let lists = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(() => {
                lists += 1;
                return Promise.resolve(json(empty));
            }),
        );
        const first = renderHook(() => usePlugins(true, false, 60_000));
        await later(10);
        expect(lists).toBe(1);
        const second = renderHook(() => usePlugins(true, false, 60_000));
        await later(10);
        expect(lists).toBe(1);
        expect(second.result.current.data).not.toBeNull();
        first.unmount();
        second.unmount();
    });

    it('SETTINGS-647: each read is due on its own period: plugins each second, permissions every five, in 60 seconds', async () => {
        vi.useFakeTimers(FAKE);
        const seen: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                seen.push(url);
                return Promise.resolve(
                    json(url === '/api/permissions' ? { problem: null, games: [] } : empty),
                );
            }),
        );
        const a = renderHook(() => usePlugins(true, false, 1000));
        const b = renderHook(() => usePermissions(true));
        await later(60_000);
        const plugins = seen.filter(u => u === '/api/plugins').length;
        const permissions = seen.filter(u => u === '/api/permissions').length;
        expect(plugins).toBeGreaterThanOrEqual(58);
        expect(plugins).toBeLessThanOrEqual(62);
        expect(permissions).toBeGreaterThanOrEqual(11);
        expect(permissions).toBeLessThanOrEqual(14);
        a.unmount();
        b.unmount();
    });

    it('SETTINGS-647: the answer of a read after a change is the one a reader that mounts later is handed', async () => {
        let n = 0;
        const read = polledRead(() => Promise.resolve((n += 1)));
        const first: number[] = [];
        const off = read.subscribe(
            () => 60_000,
            a => {
                if (a.ok) first.push(a.value);
            },
        );
        await act(async () => {
            await Promise.resolve();
        });
        expect(await read.fresh()).toBe(2);
        const late: number[] = [];
        const offLate = read.subscribe(
            () => 60_000,
            a => {
                if (a.ok) late.push(a.value);
            },
        );
        expect(late).toEqual([2]);
        expect(first).toEqual([1, 2]);
        off();
        offLate();
    });
});

describe('a read after a change that another change overtook', () => {
    it('SETTINGS-681: its answer, from before the second change, is not handed to a reader that mounts later', async () => {
        const answers: Array<(n: number) => void> = [];
        const read = polledRead(() => new Promise<number>(resolve => answers.push(resolve)));
        const off = read.subscribe(
            () => 60_000,
            () => {},
        );
        await act(async () => {
            await Promise.resolve();
        });
        /* the first poll answers, then change 1's read begins */
        answers.shift()?.(1);
        await act(async () => {
            await Promise.resolve();
        });
        const afterOne = read.fresh();
        /* change 2 begins while that read goes: the list it brings is from before change 2 */
        read.changed();
        answers.shift()?.(2);
        expect(await afterOne).toBe(2);
        const late: number[] = [];
        const offLate = read.subscribe(
            () => 60_000,
            a => {
                if (a.ok) late.push(a.value);
            },
        );
        expect(late).toEqual([]);
        off();
        offLate();
    });
});

describe('the answer held when nobody reads', () => {
    it('SETTINGS-647: the answer held is not handed to a page that reads after the last reader left', async () => {
        let n = 0;
        const read = polledRead(() => Promise.resolve((n += 1)));
        const seen: number[] = [];
        const stop = read.subscribe(
            () => 60_000,
            a => a.ok && seen.push(a.value),
        );
        await vi.waitFor(() => expect(seen).toEqual([1]));
        stop();
        /* a read after a change with no reader is not kept either */
        await read.fresh();
        const later: number[] = [];
        const second: number[] = [];
        const stopA = read.subscribe(
            () => 60_000,
            a => a.ok && later.push(a.value),
        );
        /* the second reader mounts at once, before the first answer: it is handed nothing held */
        const stopB = read.subscribe(
            () => 60_000,
            a => a.ok && second.push(a.value),
        );
        expect(second).toEqual([]);
        await vi.waitFor(() => expect(later.length).toBeGreaterThan(0));
        stopA();
        stopB();
    });
});

describe('a read that never answers', () => {
    const dead = (init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('timed out')));
        });
    const waitReal = (ms: number) =>
        act(async () => {
            await new Promise(done => setTimeout(done, ms));
        });

    it('SETTINGS-648: a dead list after an answered change: "Saving…" ends, a refusal is shown, and the page asks again', async () => {
        const restore = setReadTimeoutForTest(400);
        let lists = 0;
        let deadLists = false;
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                if (init?.method === 'POST')
                    return Promise.resolve(json({ error: 'that folder is not offered' }, 409));
                lists += 1;
                return deadLists ? dead(init) : Promise.resolve(json(empty));
            }),
        );
        const { result, unmount } = renderHook(() => usePlugins(true, false, 40));
        await waitReal(10);
        deadLists = true;
        act(() => void result.current.blockFolder('~/Games/g', true));
        await waitReal(60);
        /* the POST was answered; the list is still dead (it gives up at 400 ms), and nothing waits on it */
        expect(result.current.isSaving('folder:~/Games/g')).toBe(false);
        expect(result.current.error).toContain('that folder is not offered');
        const asked = lists;
        deadLists = false;
        await waitReal(700);
        expect(lists).toBeGreaterThan(asked + 1);
        unmount();
        restore();
    });

    it('SETTINGS-648: the permissions list gives up on a dead read and asks again', async () => {
        const restore = setReadTimeoutForTest(60);
        let reads = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                reads += 1;
                return reads === 1
                    ? dead(init)
                    : Promise.resolve(json({ problem: null, games: [] }));
            }),
        );
        const { result, unmount } = renderHook(() => usePermissions(true));
        await waitReal(30);
        expect(result.current.data).toBeNull();
        await waitReal(5200);
        expect(reads).toBeGreaterThan(1);
        expect(result.current.data).not.toBeNull();
        unmount();
        restore();
    });
});
