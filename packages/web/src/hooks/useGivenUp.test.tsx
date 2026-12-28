import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useGivenUp } from './useGivenUp.js';

describe('FIRSTRUN-21: waiting for a stated time at most', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => vi.useRealTimers());

    const tick = (ms: number) =>
        act(() => {
            vi.advanceTimersByTime(ms);
        });

    it('FIRSTRUN-21: true from the first render, false after the time, true again when what is waited for stops and starts again', () => {
        const now = { waiting: true, about: 'a' };
        const { result, rerender } = renderHook(() => useGivenUp(now.waiting, 1000, now.about));
        expect(result.current).toBe(true);
        tick(1001);
        expect(result.current).toBe(false);
        now.waiting = false;
        rerender();
        expect(result.current).toBe(false);
        now.waiting = true;
        rerender();
        expect(result.current).toBe(true);
        tick(999);
        expect(result.current).toBe(true);
        tick(2);
        expect(result.current).toBe(false);
    });

    it('FIRSTRUN-22: what is waited for changing is true in the same render, not one frame later', () => {
        const now = { about: 'a' };
        const seen: boolean[] = [];
        const { rerender } = renderHook(() => {
            const waiting = useGivenUp(true, 1000, now.about);
            seen.push(waiting);
            return waiting;
        });
        tick(1001);
        expect(seen.at(-1)).toBe(false);
        const before = seen.length;
        now.about = 'b';
        rerender();
        expect(seen.length).toBeGreaterThan(before);
        expect(seen.slice(before)).not.toContain(false);
    });

    it('FIRSTRUN-21: what is waited for changing starts the time again', () => {
        const now = { about: 'a' };
        const { result, rerender } = renderHook(() => useGivenUp(true, 1000, now.about));
        tick(1001);
        expect(result.current).toBe(false);
        now.about = 'b';
        rerender();
        tick(0);
        expect(result.current).toBe(true);
        tick(1001);
        expect(result.current).toBe(false);
    });
});
