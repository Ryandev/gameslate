import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { fetchPackData, usePackData } from './usePackData.js';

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

describe('fetchPackData named conditions (NAMEDCOND-02)', () => {
    const served = (done: { ref: string }, conditions: Record<string, unknown>) => ({
        id: 'g',
        title: 'G',
        world: { unitsPerMeter: 1 },
        buildsAssets: false,
        catalogue: {
            items: [],
            counters: [{ id: 'hearts', label: 'Hearts', max: 9 }],
            flagSets: [],
            inventoryLayouts: [],
            missions: [{ id: 'm', title: 'M', group: 'main', done }],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
            conditions,
        },
    });

    it('resolves the names once, so what the app reads holds no { ref }', async () => {
        stubPack(200, served({ ref: 'got' }, { got: { counter: 'hearts', gte: 2 } }));
        const pack = await fetchPackData('g');
        expect(pack?.catalogue.missions[0]?.done).toEqual({ counter: 'hearts', gte: 2 });
    });

    it('refuses a pack whose name names nothing', async () => {
        stubPack(200, served({ ref: 'ghost' }, {}));
        await expect(fetchPackData('g')).rejects.toThrow(/unknown condition "ghost"/);
    });
});
