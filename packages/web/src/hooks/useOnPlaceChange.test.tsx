import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useOnPlaceChange } from './useOnPlaceChange.js';

describe('useOnPlaceChange', () => {
    it('resets on a new place, not when the reset callback or other data is replaced', () => {
        const calls: string[] = [];
        let place = 'oot:kokiri';
        let mapConfig = { layers: ['a'] };
        const hook = renderHook(() =>
            /* a fresh callback every render, as MapPanel's closes over fresh state */
            useOnPlaceChange(place, () => {
                calls.push(`${place}:${mapConfig.layers.join()}`);
            }),
        );
        expect(calls).toEqual(['oot:kokiri:a']);

        mapConfig = { layers: ['a', 'b'] }; /* map data refreshed in the same place */
        hook.rerender();
        expect(calls).toHaveLength(1);

        place = 'oot:deku-tree';
        hook.rerender();
        expect(calls).toEqual(['oot:kokiri:a', 'oot:deku-tree:a,b']);
        hook.unmount();
    });

    it('calls the latest reset callback', () => {
        const first = vi.fn();
        const second = vi.fn();
        let place = 'p1';
        let reset = first;
        const hook = renderHook(() => useOnPlaceChange(place, reset));
        reset = second;
        place = 'p2';
        hook.rerender();
        expect(first).toHaveBeenCalledTimes(1);
        expect(second).toHaveBeenCalledTimes(1);
        hook.unmount();
    });
});
