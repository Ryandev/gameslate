import { describe, expect, it } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useAnswerSince } from './useAnswerSince.js';

describe('FIRSTRUN-21: an answer received since this game was wanted', () => {
    it('FIRSTRUN-21: no game or no data is none; a list kept from the game before is not an answer for the next', () => {
        const now: { game: string | null; data: object | null } = { game: null, data: null };
        const { result, rerender } = renderHook(() => useAnswerSince(now.game, now.data));
        expect(result.current).toBe(false);
        now.game = 'a';
        rerender();
        expect(result.current).toBe(false);
        now.data = { list: 1 };
        rerender();
        expect(result.current).toBe(true);
        /* another game: the list in hand is the last game's */
        now.game = 'b';
        rerender();
        expect(result.current).toBe(false);
        now.data = { list: 2 };
        rerender();
        expect(result.current).toBe(true);
        now.game = null;
        rerender();
        expect(result.current).toBe(false);
    });
});
