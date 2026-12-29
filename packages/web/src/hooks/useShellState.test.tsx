import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useShellState } from './useShellState.js';
import { VIEWED_AREA_KEY } from './viewedAreaSaved.js';

describe('SHELL-64: the place the Map was opened on survives a reload of the tab', () => {
    afterEach(() => sessionStorage.clear());

    const area = { gameId: 'g', locationId: 'keep', wasFollowing: true, layerId: 'f2' };

    it('a new page of the same tab opens on the same place and floor', () => {
        const first = renderHook(() => useShellState());
        act(() => first.result.current.setViewedArea(area));
        first.unmount();
        const reloaded = renderHook(() => useShellState());
        expect(reloaded.result.current.viewedArea).toEqual(area);
    });

    it('a visit that is over is not brought back', () => {
        const first = renderHook(() => useShellState());
        act(() => first.result.current.setViewedArea(area));
        act(() => first.result.current.setViewedArea(null));
        first.unmount();
        expect(renderHook(() => useShellState()).result.current.viewedArea).toBeNull();
    });

    it('a saved value that is not an area is ignored', () => {
        sessionStorage.setItem(VIEWED_AREA_KEY, '{"locationId":7}');
        expect(renderHook(() => useShellState()).result.current.viewedArea).toBeNull();
        sessionStorage.setItem(VIEWED_AREA_KEY, 'not json');
        expect(renderHook(() => useShellState()).result.current.viewedArea).toBeNull();
    });
});

describe('SETTINGS-374: a link from the app to a game opens its page in Settings', () => {
    afterEach(() => {
        window.location.hash = '';
    });

    it("openGame opens Settings at the game's page", () => {
        const hook = renderHook(() => useShellState());
        act(() => hook.result.current.openGame('mm'));
        expect(window.location.hash).toBe('#settings/games/mm');
        expect(hook.result.current.showGlobalSettings).toBe(true);
    });
});

describe('MAP-30: the cells a list opened the map on', () => {
    it('MAP-30: each tap is a new focus, marked centred only by its own number', () => {
        const hook = renderHook(() => useShellState());
        act(() => hook.result.current.focusCells(['n1_1'], 'keep'));
        expect(hook.result.current.cellFocus).toEqual({
            cells: ['n1_1'],
            locationId: 'keep',
            seq: 1,
            applied: false,
        });
        act(() => hook.result.current.focusCells(['n2_1'], 'keep'));
        /* a late "centred" for the first tap leaves the second waiting */
        act(() => hook.result.current.markCellFocusApplied(1));
        expect(hook.result.current.cellFocus?.applied).toBe(false);
        act(() => hook.result.current.markCellFocusApplied(2));
        expect(hook.result.current.cellFocus).toMatchObject({ seq: 2, applied: true });
    });

    it('MAP-30: a new place drops the focus, so coming back shows no gold edge', () => {
        const hook = renderHook(() => useShellState());
        act(() => hook.result.current.focusCells(['n1_1'], 'keep'));
        act(() => hook.result.current.leaveCellFocus('keep'));
        expect(hook.result.current.cellFocus?.cells).toEqual(['n1_1']);
        act(() => hook.result.current.leaveCellFocus('hall'));
        expect(hook.result.current.cellFocus).toBeNull();
        act(() => hook.result.current.leaveCellFocus('keep'));
        expect(hook.result.current.cellFocus).toBeNull();
        /* the next tap is numbered past the dropped one */
        act(() => hook.result.current.focusCells(['n2_1'], 'keep'));
        expect(hook.result.current.cellFocus?.seq).toBe(2);
    });
});

describe("REPORTS-25: a stopped line's Details", () => {
    it('opens Settings at the problem, numbered per tap, and the focus goes with Settings', () => {
        const hook = renderHook(() => useShellState());
        act(() => hook.result.current.openProblem(4));
        expect(hook.result.current.showGlobalSettings).toBe(true);
        expect(hook.result.current.problemFocus).toEqual({ problemId: 4, seq: 1 });
        act(() => hook.result.current.openProblem(4));
        expect(hook.result.current.problemFocus).toEqual({ problemId: 4, seq: 2 });
        act(() => hook.result.current.setShowGlobalSettings(false));
        expect(hook.result.current.problemFocus).toBeNull();
        act(() => hook.result.current.setShowGlobalSettings(true));
        expect(hook.result.current.problemFocus).toBeNull();
    });
});

describe('SETTINGS-158: an address that names Settings opens it', () => {
    const at = (hash: string) => {
        window.location.hash = hash;
        return renderHook(() => useShellState()).result.current.showGlobalSettings;
    };

    it.each(['#settings', '#settings/about', '#settings/nope'])(
        'SETTINGS-158: %s opens the Settings tab',
        hash => {
            expect(at(hash)).toBe(true);
        },
    );

    it.each(['', '#pair=abc', '#panels=map', '#token=x'])(
        'SETTINGS-158: %j opens nothing: a pairing link and an older link are left as they are',
        hash => {
            expect(at(hash)).toBe(false);
            expect(window.location.hash).toBe(hash);
        },
    );
});
