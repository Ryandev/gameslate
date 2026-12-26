import type { GameState, PackData } from '@gameslate/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { state } from '../testing/fixtures.js';
import { renderHook } from '../testing/renderHook.js';
import { usePanelNav } from './usePanelNav.js';

const noMap: PackData = {
    id: 'puzzle',
    title: 'Puzzle',
    world: { unitsPerMeter: 1 },
    panels: { map: false },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};

describe('usePanelNav with a pack that leaves out the map', () => {
    afterEach(() => localStorage.clear());

    it('drops the map from the panels shown and moves the front panel off it', () => {
        localStorage.setItem(STORAGE_KEYS.activePanel, 'map');
        let pack: PackData | undefined = undefined;
        const hook = renderHook(() => usePanelNav(pack, false));
        expect(hook.result.current.enabledPanels).toContain('map');
        expect(hook.result.current.activePanel).toBe('map');

        pack = noMap;
        hook.rerender();
        expect(hook.result.current.enabledPanels).toEqual(['inventory', 'missions', 'chat']);
        expect(hook.result.current.activePanel).toBe('inventory');
        /* the saved choice stays, for the next game that has a map */
        expect(localStorage.getItem(STORAGE_KEYS.activePanel)).toBe('map');
        hook.unmount();
    });
});

describe('usePanelNav with a player who chose Inventory (#562)', () => {
    afterEach(() => localStorage.clear());

    /* The pack, the actor notes and the live state arrive after the click on a tab; none of
     * them may put the player back on the Map (ui:demo's "Inventory tab didn't open"). */
    it('keeps Inventory in front as the pack, the notes and the live state arrive and go', () => {
        let pack: PackData | undefined = undefined;
        let notes = false;
        let live: GameState | null = null;
        const hook = renderHook(() => usePanelNav(pack, notes, live));
        act(() => hook.result.current.setActivePanel('inventory'));
        const steps: Array<() => void> = [
            () => (pack = noMap),
            () => (notes = true),
            () => (live = state()),
            () => (live = null),
            () => (pack = undefined),
            () => (notes = false),
        ];
        for (const step of steps) {
            step();
            hook.rerender();
            expect(hook.result.current.activePanel).toBe('inventory');
        }
        expect(localStorage.getItem(STORAGE_KEYS.activePanel)).toBe('inventory');
        hook.unmount();
    });
});
