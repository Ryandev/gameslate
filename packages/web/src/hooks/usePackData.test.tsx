import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { fetchPackData, forgetKeptPacks, usePackData } from './usePackData.js';

const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));

function stubPack(status: number, body: unknown) {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

afterEach(() => {
    vi.unstubAllGlobals();
    forgetKeptPacks();
});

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

describe('PACKXFER-03: the parsed pack is kept while its ETag is the same', () => {
    const pack = (title: string) => ({
        id: 'g',
        title,
        world: { unitsPerMeter: 1 },
        buildsAssets: false,
        catalogue: {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
        },
    });
    /* what the page sees of each fetch: the headers, and whether anyone read the body */
    function serve(answers: Array<{ etag: string | null; title: string }>) {
        const read: string[] = [];
        let n = 0;
        vi.stubGlobal('fetch', () => {
            const a = answers[Math.min(n++, answers.length - 1)]!;
            const res = new Response(JSON.stringify(pack(a.title)), {
                status: 200,
                headers: a.etag === null ? {} : { ETag: a.etag },
            });
            const json = res.json.bind(res);
            res.json = () => (read.push(a.title), json());
            return Promise.resolve(res);
        });
        return read;
    }

    it('PACKXFER-03: the same ETag (a 304 the browser turned into a 200) is not parsed again, and is the same object', async () => {
        const read = serve([
            { etag: '"a"', title: 'One' },
            { etag: '"a"', title: 'One' },
        ]);
        const first = await fetchPackData('g');
        const second = await fetchPackData('g');
        expect(second).toBe(first);
        expect(read).toEqual(['One']);
    });

    it('PACKXFER-03: another ETag is parsed and checked in full, and replaces the kept pack', async () => {
        const read = serve([
            { etag: '"a"', title: 'One' },
            { etag: '"b"', title: 'Two' },
            { etag: '"b"', title: 'Two' },
        ]);
        const first = await fetchPackData('g');
        const second = await fetchPackData('g');
        expect(second?.title).toBe('Two');
        expect(second).not.toBe(first);
        expect(await fetchPackData('g')).toBe(second);
        expect(read).toEqual(['One', 'Two']);
    });

    it('PACKXFER-03: a response with no ETag is always parsed', async () => {
        const read = serve([
            { etag: null, title: 'One' },
            { etag: null, title: 'One' },
        ]);
        await fetchPackData('g');
        await fetchPackData('g');
        expect(read).toEqual(['One', 'One']);
    });

    it('PACKXFER-03: a changed pack that fails its schema is refused, not served from the kept one', async () => {
        serve([{ etag: '"a"', title: 'One' }]);
        await fetchPackData('g');
        vi.stubGlobal('fetch', () =>
            Promise.resolve(new Response('{"id":1}', { status: 200, headers: { ETag: '"b"' } })),
        );
        await expect(fetchPackData('g')).rejects.toThrow(/fails its schema/);
        /* nothing is kept across a refused answer: the old tag is parsed afresh */
        const read = serve([{ etag: '"a"', title: 'One' }]);
        await fetchPackData('g');
        expect(read).toEqual(['One']);
    });

    it('PACKXFER-03: each game keeps its own, and a 404 drops what was kept', async () => {
        const read = serve([{ etag: '"a"', title: 'One' }]);
        await fetchPackData('g');
        await fetchPackData('h');
        expect(read).toEqual(['One', 'One']);
        stubPack(404, {});
        expect(await fetchPackData('g')).toBeNull();
        const again = serve([{ etag: '"a"', title: 'One' }]);
        await fetchPackData('g');
        expect(again).toEqual(['One']);
    });

    it('PACKXFER-03: a re-sync of the hook keeps the same pack object', async () => {
        serve([{ etag: '"a"', title: 'One' }]);
        let tick = 0;
        const hook = renderHook(() => usePackData('g', tick));
        await settle();
        const first = hook.result.current.pack;
        expect(first?.title).toBe('One');
        tick = 1;
        hook.rerender();
        await settle();
        expect(hook.result.current.pack).toBe(first);
        hook.unmount();
    });
});
