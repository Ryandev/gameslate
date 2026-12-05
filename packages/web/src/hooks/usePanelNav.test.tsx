import type { PackData } from '@gameslate/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../appConfig.js';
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

const ALL_ON = { map: true, inventory: true, missions: true, reference: true, chat: true };

describe('usePanelNav with a pack that leaves out the map', () => {
    afterEach(() => localStorage.clear());

    it('drops the map from the panels shown and moves the front panel off it', () => {
        localStorage.setItem(STORAGE_KEYS.activePanel, 'map');
        let pack: PackData | undefined = undefined;
        const hook = renderHook(() => usePanelNav(ALL_ON, pack));
        expect(hook.result.current.enabledPanels).toContain('map');
        expect(hook.result.current.activePanel).toBe('map');

        pack = noMap;
        hook.rerender();
        expect(hook.result.current.enabledPanels).toEqual(['inventory', 'missions', 'chat']);
        expect(hook.result.current.panelAvailable('map')).toBe(false);
        expect(hook.result.current.activePanel).toBe('inventory');
        /* the saved choice stays, for the next game that has a map */
        expect(localStorage.getItem(STORAGE_KEYS.activePanel)).toBe('map');
        hook.unmount();
    });

    it('shows nothing when the map was the only panel on', () => {
        const hook = renderHook(() =>
            usePanelNav(
                { map: true, inventory: false, missions: false, reference: false, chat: false },
                noMap,
            ),
        );
        expect(hook.result.current.enabledPanels).toEqual([]);
        hook.unmount();
    });
});
