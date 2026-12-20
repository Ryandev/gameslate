import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { usePackData } from './usePackData.js';

const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));

function stubPack(status: number, body: unknown) {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

afterEach(() => vi.unstubAllGlobals());

describe('usePackData', () => {
    it('has no pack and no error for a game no plugin covers', async () => {
        stubPack(404, { error: 'No plugin provides g' });
        const hook = renderHook(() => usePackData('g', 0));
        await settle();
        expect(hook.result.current).toEqual({ pack: undefined, error: null, loading: false });
        hook.unmount();
    });

    /* review fix: a failure read as "this game has no pack", and the panels went quietly empty */
    it('keeps the reason when the pack could not be fetched', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        stubPack(500, { error: 'boom' });
        const hook = renderHook(() => usePackData('g', 0));
        await settle();
        expect(hook.result.current).toEqual({
            pack: undefined,
            error: 'pack g: HTTP 500',
            loading: false,
        });
        hook.unmount();
        err.mockRestore();
    });

    it('SHELL-30: says the pack is loading until it answers, for a new game again, but not on a re-sync of the same one or with no game', async () => {
        let answer: (r: Response) => void = () => undefined;
        vi.stubGlobal(
            'fetch',
            () =>
                new Promise<Response>(r => {
                    answer = r;
                }),
        );
        let game: string | null = 'g';
        let tick = 0;
        const hook = renderHook(() => usePackData(game, tick));
        expect(hook.result.current).toEqual({ pack: undefined, error: null, loading: true });
        act(() => answer(new Response('{}', { status: 404 })));
        await settle();
        expect(hook.result.current.loading).toBe(false);
        tick = 1;
        hook.rerender();
        expect(hook.result.current.loading).toBe(false);
        game = 'h';
        hook.rerender();
        expect(hook.result.current.loading).toBe(true);
        game = null;
        hook.rerender();
        expect(hook.result.current.loading).toBe(false);
        hook.unmount();
    });
});
