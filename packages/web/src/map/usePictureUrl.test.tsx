// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { usePictureUrl } from './usePictureUrl.js';

/* each picture asked for, and what the browser then says of it */
const asked: { src: string; onload?: () => void; onerror?: () => void }[] = [];
class FakeImage {
    src = '';
    onload?: () => void;
    onerror?: () => void;
    constructor() {
        asked.push(this);
    }
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
    asked.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('Image', FakeImage);
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('MAP-594: a painted picture that did not load is asked for again', () => {
    it('keeps the address while it loads, and gives a new one once it comes after failing', async () => {
        const url = '/local-assets/g/maps/f.webp?r=1';
        const hook = renderHook(() => usePictureUrl(url));
        expect(hook.result.current).toEqual({ url, failed: false });
        act(() => asked[0]?.onerror?.());
        expect(hook.result.current).toEqual({ url, failed: true });
        await pass(1000);
        expect(asked[1]?.src).toBe(`${url}&again=1`);
        act(() => asked[1]?.onload?.());
        expect(hook.result.current).toEqual({ url: `${url}&again=1`, failed: false });
        await pass(60_000);
        expect(asked).toHaveLength(2);
        hook.unmount();
    });

    it('asks for nothing where no picture is shown, and stops when the floor goes', async () => {
        const none = renderHook(() => usePictureUrl(null));
        expect(none.result.current).toEqual({ url: null, failed: false });
        expect(asked).toHaveLength(0);
        none.unmount();
        const hook = renderHook(() => usePictureUrl('/f.webp'));
        act(() => asked[0]?.onerror?.());
        hook.unmount();
        await pass(60_000);
        expect(asked).toHaveLength(1);
    });
});
