import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useVectorFloorplan } from './useVectorFloorplan.js';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
<rect x="1" y="1" width="4" height="4" fill="#aaa"/>
<g fill="#13263e"><polygon points="1,1 5,1 5,5" data-room="3"/></g></svg>`;

function stubFetch(responses: Record<string, string | null>) {
    vi.stubGlobal('fetch', (url: string) => {
        const body = responses[url];
        return Promise.resolve(
            body === null || body === undefined
                ? new Response('', { status: 404 })
                : new Response(body, { status: 200 }),
        );
    });
}

const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));

afterEach(() => vi.unstubAllGlobals());

describe('useVectorFloorplan', () => {
    it('parses the floor SVG into shapes', async () => {
        stubFetch({ '/a.svg': SVG });
        const hook = renderHook(() => useVectorFloorplan('/a.svg'));
        expect(hook.result.current.plan).toBeNull();
        await settle();
        expect(hook.result.current.plan?.shapes.length).toBeGreaterThan(0);
        hook.unmount();
    });

    it("never returns the previous floor's plan or rooms for a floor that failed to load", async () => {
        stubFetch({ '/a.svg': SVG, '/b.svg': null });
        let url = '/a.svg';
        const hook = renderHook(() => useVectorFloorplan(url));
        await settle();
        expect(hook.result.current.plan).not.toBeNull();
        url = '/b.svg';
        hook.rerender();
        /* still loading: a search for a cell waits (MAP-30) */
        expect(hook.result.current).toEqual({ plan: null, roomPolygons: [], settled: false });
        await settle();
        /* failed: settled, with nothing to find a cell in */
        expect(hook.result.current).toEqual({ plan: null, roomPolygons: [], settled: true });
        hook.unmount();
    });

    it('MAP-32: keeps the drawing shown while its rebuilt revision loads, then shows the new one', async () => {
        const NEW = SVG.replace('data-room="3"', 'data-room="3" data-cell="new"');
        stubFetch({ '/m/a.svg?r=1': SVG, '/m/a.svg?r=2': NEW });
        let url = '/m/a.svg?r=1';
        const hook = renderHook(() => useVectorFloorplan(url));
        await settle();
        const before = hook.result.current.plan;
        expect(before).not.toBeNull();
        url = '/m/a.svg?r=2';
        hook.rerender();
        /* the same drawing, rebuilt: no blank map while it loads */
        expect(hook.result.current.plan).toBe(before);
        expect(hook.result.current.settled).toBe(false);
        await settle();
        expect(hook.result.current.plan?.shapes.some(s => s.cell === 'new')).toBe(true);
        hook.unmount();
    });
});

describe('MAP-590: a drawing the PC did not give is asked for again', () => {
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    afterEach(() => vi.useRealTimers());

    it('draws once the PC answers, and one that is not there is not asked for again', async () => {
        vi.useFakeTimers();
        const fetches = vi
            .fn<() => Promise<Response>>()
            .mockRejectedValueOnce(new TypeError('Load failed'))
            .mockResolvedValueOnce(new Response('', { status: 503 }))
            .mockResolvedValueOnce(new Response(SVG, { status: 200 }))
            .mockResolvedValue(new Response('', { status: 404 }));
        vi.stubGlobal('fetch', fetches);
        let url = '/a.svg';
        const hook = renderHook(() => useVectorFloorplan(url));
        await pass(0);
        expect(hook.result.current).toMatchObject({ plan: null, settled: true });
        await pass(3000);
        expect(hook.result.current.plan).not.toBeNull();
        expect(fetches).toHaveBeenCalledTimes(3);
        url = '/gone.svg';
        hook.rerender();
        await pass(60_000);
        expect(fetches).toHaveBeenCalledTimes(4);
        hook.unmount();
    });
});
