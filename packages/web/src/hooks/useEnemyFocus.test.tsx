import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useEnemyFocus } from './useEnemyFocus.js';

describe('ITEMS-94: asking Ref for an enemy', () => {
    it('ITEMS-94: a name brings Ref to the front and sets the ask, each press a new one; once applied it is dropped', () => {
        const setPanel = vi.fn();
        const h = renderHook(() => useEnemyFocus(setPanel, true));
        act(() => h.result.current.showEnemy?.('bat'));
        expect(setPanel).toHaveBeenCalledWith('reference');
        expect(h.result.current.enemyFocus).toEqual({ key: 'bat', seq: 1 });
        act(() => h.result.current.showEnemy?.('bat'));
        expect(h.result.current.enemyFocus?.seq).toBe(2);
        act(() => h.result.current.enemyApplied());
        expect(h.result.current.enemyFocus).toBeNull();
    });

    it('ITEMS-94: with no enemy list a name asks nothing', () => {
        const h = renderHook(() => useEnemyFocus(vi.fn(), false));
        expect(h.result.current.showEnemy).toBeNull();
    });
});
