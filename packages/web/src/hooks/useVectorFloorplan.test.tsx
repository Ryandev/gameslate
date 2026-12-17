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
});
