import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { savingKey, usePermissions } from './usePermissions.js';

/* The Permissions page on a busy PC (docs/specs/settings.md, SETTINGS-640, 645, 646): the same
 * rules as the plugins' list, for the answers the page sends. */

const FAKE = {
    toFake: [
        'setTimeout' as const,
        'clearTimeout' as const,
        'setInterval' as const,
        'clearInterval' as const,
    ],
};
const listing = { problem: null, games: [] };
const json = () => new Response(JSON.stringify(listing), { status: 200 });

let release: Array<() => void> = [];
const reads: string[] = [];
const posts: Array<{ url: string; init: RequestInit | undefined }> = [];
let quick = false;

function slowPc() {
    quick = false;
    release = [];
    reads.length = 0;
    posts.length = 0;
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            if (init?.method === 'POST') posts.push({ url, init });
            else reads.push(url);
            return new Promise<Response>(resolve => {
                if (quick) resolve(json());
                else release.push(() => resolve(json()));
            });
        }),
    );
}
const answer = () =>
    act(async () => {
        release.shift()?.();
        await Promise.resolve();
    });
const later = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

afterEach(async () => {
    quick = true;
    await act(async () => {
        for (const r of release.splice(0)) r();
        await Promise.resolve();
    });
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('usePermissions on a busy PC', () => {
    it('SETTINGS-640: asks for the list again only after the last answer, with the page’s own clock', async () => {
        vi.useFakeTimers(FAKE);
        slowPc();
        const { unmount } = renderHook(() => usePermissions(true));
        await later(0);
        await later(60_000);
        expect(reads).toHaveLength(1);
        await answer();
        await later(5000);
        expect(reads).toHaveLength(2);
        unmount();
    });

    it('SETTINGS-645: an answer being saved says so, for its own control only, until the PC has answered', async () => {
        vi.useFakeTimers(FAKE);
        slowPc();
        const { result, unmount } = renderHook(() => usePermissions(true));
        await later(0);
        await answer();
        const press = { route: 'read', gameId: 'oot', on: false } as const;
        expect(result.current.isSaving(savingKey(press))).toBe(false);
        act(() => result.current.change(press));
        expect(result.current.isSaving(savingKey(press))).toBe(true);
        expect(result.current.isSaving(savingKey({ route: 'read', gameId: 'mm', on: false }))).toBe(
            false,
        );
        await answer();
        await later(0);
        expect(result.current.isSaving(savingKey(press))).toBe(false);
        unmount();
    });

    it('SETTINGS-645: two folder controls whose ids and paths run together have keys of their own', () => {
        const one = savingKey({ route: 'folder', gameId: 'a', folder: 'b:c', on: true });
        const two = savingKey({ route: 'folder', gameId: 'a:b', folder: 'c', on: true });
        expect(one).not.toBe(two);
    });

    it('SETTINGS-646: the answer is sent when pressed and let finish after the page is left', async () => {
        vi.useFakeTimers(FAKE);
        slowPc();
        const { result, unmount } = renderHook(() => usePermissions(true));
        await later(0);
        await answer();
        act(() => result.current.change({ route: 'read', gameId: 'oot', on: false }));
        expect(posts).toHaveLength(1);
        expect(posts[0]?.init?.keepalive).toBe(true);
        unmount();
        await answer();
        expect(posts).toHaveLength(1);
    });
});
