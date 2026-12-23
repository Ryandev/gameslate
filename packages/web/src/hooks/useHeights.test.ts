import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeHeights } from '@gameslate/sdk';
import { fetchHeights } from './useHeights.js';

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

describe('MAP-74: the app checks a heights file again before it draws it', () => {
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
    ])('does not draw a file that is %s (MAP-69)', async (_w, bytes) => {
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
