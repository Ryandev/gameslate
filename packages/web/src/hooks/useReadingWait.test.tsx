import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consentState } from '../testing/consent.js';
import { renderHook } from '../testing/renderHook.js';
import { READING_WAIT_MS, useReadingWait } from './useReadingWait.js';

const reading = (...ids: string[]) =>
    consentState({
        reading: ids.map(id => ({
            game: { id, name: `Game ${id}` },
            plugin: { id: 'p', name: 'P' },
        })),
    });

describe('FIRSTRUN-22: how long the page waits for a game it allowed', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => vi.useRealTimers());

    it('FIRSTRUN-22: the game is waited for until its time is up, then the page is as without it', () => {
        const now = { consent: reading('a'), unread: false };
        const { result } = renderHook(() => useReadingWait(now.consent, now.unread));
        expect(result.current?.reading).toHaveLength(1);
        act(() => {
            vi.advanceTimersByTime(READING_WAIT_MS - 1);
        });
        expect(result.current?.reading).toHaveLength(1);
        act(() => {
            vi.advanceTimersByTime(2);
        });
        expect(result.current?.reading).toEqual([]);
    });

    it('FIRSTRUN-22: another game being read starts the time again; nothing read is no wait', () => {
        const now = { consent: reading('a'), unread: false };
        const { result, rerender } = renderHook(() => useReadingWait(now.consent, now.unread));
        act(() => {
            vi.advanceTimersByTime(READING_WAIT_MS + 1);
        });
        expect(result.current?.reading).toEqual([]);
        now.consent = reading('b');
        rerender();
        act(() => {
            vi.advanceTimersByTime(0);
        });
        expect(result.current?.reading).toHaveLength(1);
        now.consent = consentState();
        rerender();
        expect(result.current).toEqual(consentState());
    });

    it('FIRSTRUN-22: while the PC cannot read the game, nothing is waited for', () => {
        const { result } = renderHook(() => useReadingWait(reading('a'), true));
        expect(result.current?.reading).toEqual([]);
    });
});
