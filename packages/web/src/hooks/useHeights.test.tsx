// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEIGHTS_CELLS_MAX_BYTES, encodeHeights } from '@mabelguide/sdk';
import { renderHook } from '../testing/renderHook.js';
import { fetchHeights, useHeights } from './useHeights.js';

const answer = (body: Uint8Array | null, status = 200) =>
    vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
            body === null
                ? Promise.reject(new Error('offline'))
                : new Response(body.slice().buffer, { status }),
        ),
    );
afterEach(() => vi.unstubAllGlobals());

const good = encodeHeights({
    triangles: [[0, 0, 0, 5, 0, 0, 0, 5, 40]],
    walls: [[0, 0, 5, 5, 1, 2]],
});
const withFloat = (offset: number, value: number) => {
    const out = good.slice();
    new DataView(out.buffer).setFloat32(offset, value, true);
    return out;
};

describe('MAP-77: the app checks a heights file again before it draws it', () => {
    it('reads a file that passes', async () => {
        answer(good);
        const data = await fetchHeights('/x/maps/a.heights.bin');
        expect(Array.from(data?.triangles ?? [])).toEqual([0, 0, 0, 5, 0, 0, 0, 5, 40]);
        expect(Array.from(data?.walls ?? [])).toEqual([0, 0, 5, 5, 1, 2]);
    });

    it.each<[string, Uint8Array]>([
        ['truncated', good.subarray(0, good.length - 3)],
        ['longer than its counts', new Uint8Array([...good, 1, 2, 3, 4])],
        ['empty', new Uint8Array(0)],
        ['a page of text', new TextEncoder().encode('<html>not found</html>')],
        ['holding a NaN', withFloat(16 + 8, NaN)],
        ['holding an infinity', withFloat(16 + 4, Infinity)],
        ['a wall upside down', withFloat(16 + 36 + 16, 99)],
    ])('does not draw a file that is %s (MAP-72)', async (_w, bytes) => {
        answer(bytes);
        expect(await fetchHeights('/x/maps/a.heights.bin')).toBeNull();
    });

    it('does not draw a missing file, or one it could not fetch', async () => {
        answer(new Uint8Array(0), 404);
        expect(await fetchHeights('/x')).toBeNull();
        answer(null);
        expect(await fetchHeights('/x')).toBeNull();
    });
});

describe('MAP-77: a file bigger than any heights file is never read', () => {
    it('refuses one whose length it announces', async () => {
        const arrayBuffer = vi.fn(() => Promise.resolve(new ArrayBuffer(0)));
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve({
                    ok: true,
                    status: 200,
                    headers: new Headers({ 'content-length': String(HEIGHTS_CELLS_MAX_BYTES + 1) }),
                    arrayBuffer,
                }),
            ),
        );
        expect(await fetchHeights('/x')).toBeNull();
        expect(arrayBuffer).not.toHaveBeenCalled();
    });

    it('refuses one that turns out bigger than it said', async () => {
        answer(new Uint8Array(HEIGHTS_CELLS_MAX_BYTES + 1));
        expect(await fetchHeights('/x')).toBeNull();
    });
});

describe('MAP-77: the heights of one drawing stay while its next revision loads', () => {
    const flush = () => act(() => new Promise<void>(done => setTimeout(done, 5)));

    it('keeps the old file under a new revision, and drops it for another drawing', async () => {
        let url = '/local-assets/g/maps/a.svg?r=1';
        const reach = () => 900 as number | undefined;
        const pending: Array<() => void> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((u: string) =>
                u.includes('r=1')
                    ? Promise.resolve(new Response(good.slice().buffer))
                    : new Promise<Response>(done =>
                          pending.push(() => done(new Response(good.slice().buffer))),
                      ),
            ),
        );
        const hook = renderHook(() => useHeights(url, reach()));
        await flush();
        const first = hook.result.current;
        expect(first).not.toBeNull();
        url = '/local-assets/g/maps/a.svg?r=2';
        hook.rerender();
        await flush();
        expect(hook.result.current).toBe(first);
        url = '/local-assets/g/maps/b.svg?r=2';
        hook.rerender();
        await flush();
        expect(hook.result.current).toBeNull();
        pending.forEach(done => done());
    });
});

describe('MAP-109: the app reads a version 2 file, and not one past the cap', () => {
    const two = encodeHeights({
        triangles: [[0, 0, 0, 5, 0, 0, 0, 5, 40]],
        walls: [[0, 0, 5, 5, 1, 2]],
        triangleCells: ['hall'],
        wallCells: ['tower'],
    });

    it('reads the cells a version 2 file names', async () => {
        expect(two[4]).toBe(2);
        answer(two);
        const data = await fetchHeights('/x/maps/a.heights.bin');
        expect(Array.from(data?.cells?.triangles ?? [])).toEqual([1]);
        expect(Array.from(data?.cells?.walls ?? [])).toEqual([2]);
        expect(data?.cells?.names).toEqual(['hall', 'tower']);
    });

    it('does not draw a version 2 file cut short, or with a slot past its names', async () => {
        answer(two.subarray(0, two.length - 2));
        expect(await fetchHeights('/x')).toBeNull();
        const bad = two.slice();
        /* the triangle's slot: after the 20-byte header and the 15 floats */
        new DataView(bad.buffer).setUint16(20 + 15 * 4, 9, true);
        answer(bad);
        expect(await fetchHeights('/x')).toBeNull();
    });

    it('reads a file of exactly the cap, which is not past it', async () => {
        /* the length check passes at the cap; the file is then refused as no heights file (MAP-77) */
        const arrayBuffer = vi.fn(() => Promise.resolve(new ArrayBuffer(0)));
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve({
                    ok: true,
                    status: 200,
                    headers: new Headers({ 'content-length': String(HEIGHTS_CELLS_MAX_BYTES) }),
                    arrayBuffer,
                }),
            ),
        );
        expect(await fetchHeights('/x')).toBeNull();
        expect(arrayBuffer).toHaveBeenCalled();
    });
});
