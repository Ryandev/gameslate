import { ReferenceSectionSchema, type GameState, type PackData } from '@gameslate/sdk';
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

    /* a pack that keeps the Map, without or with a Reference of its own or from its actor notes */
    const withMap: PackData = { ...noMap, panels: {} };
    const withNotes: PackData = {
        ...withMap,
        catalogue: {
            ...noMap.catalogue,
            actorNotes: { file: 'actors.json', reference: { id: 'foes', title: 'Foes' } },
        },
    };
    /* a Reference section drawn only while the flag `open` holds: no state reads as drawn, a state
     * without the flag leaves it out */
    const gated: PackData = {
        ...withMap,
        catalogue: {
            ...noMap.catalogue,
            reference: [
                ReferenceSectionSchema.parse({
                    id: 'tips',
                    title: 'Tips',
                    when: { flag: 'open' },
                    entries: [{ id: 'a', title: 'A' }],
                }),
            ],
        },
    };

    /* Each step arrives after the click on a tab and must change what the pages offer (so the
     * test can't pass for want of anything happening), yet none may move the player off Inventory
     * or back to the Map (ui:demo's "Inventory tab didn't open"). */
    function walk(
        start: { pack: PackData | undefined; notes: boolean; live: GameState | null },
        steps: Array<{ name: string; to: Partial<typeof start>; reference: 'in' | 'out' | 'same' }>,
    ) {
        const now = { ...start };
        const hook = renderHook(() => usePanelNav(now.pack, now.notes, now.live));
        act(() => hook.result.current.setActivePanel('inventory'));
        for (const step of steps) {
            const before = hook.result.current.enabledPanels;
            Object.assign(now, step.to);
            hook.rerender();
            const after = hook.result.current.enabledPanels;
            expect(after.includes('reference') && !before.includes('reference'), step.name).toBe(
                step.reference === 'in',
            );
            expect(!after.includes('reference') && before.includes('reference'), step.name).toBe(
                step.reference === 'out',
            );
            expect(hook.result.current.activePanel, step.name).toBe('inventory');
        }
        expect(localStorage.getItem(STORAGE_KEYS.activePanel)).toBe('inventory');
        hook.unmount();
        return steps.length;
    }

    it('keeps Inventory as a pack without a map arrives and goes', () => {
        let pack: PackData | undefined = undefined;
        const hook = renderHook(() => usePanelNav(pack, false, null));
        act(() => hook.result.current.setActivePanel('inventory'));
        pack = noMap;
        hook.rerender();
        expect(hook.result.current.enabledPanels).not.toContain('map');
        expect(hook.result.current.activePanel).toBe('inventory');
        pack = withMap;
        hook.rerender();
        expect(hook.result.current.enabledPanels).toContain('map');
        expect(hook.result.current.activePanel).toBe('inventory');
        hook.unmount();
    });

    it('keeps Inventory as the actor notes build and go: Reference comes and goes', () => {
        const walked = walk({ pack: undefined, notes: false, live: null }, [
            { name: 'the pack arrives', to: { pack: withNotes }, reference: 'same' },
            { name: 'the notes are built', to: { notes: true }, reference: 'in' },
            { name: 'the notes go', to: { notes: false }, reference: 'out' },
            { name: 'the pack goes', to: { pack: undefined }, reference: 'same' },
        ]);
        expect(walked).toBe(4);
    });

    it('keeps Inventory as a when-gated Reference section appears and disappears with the state', () => {
        const closed = state({ flags: { open: false } });
        const open = state({ flags: { open: true } });
        const walked = walk({ pack: undefined, notes: false, live: null }, [
            { name: 'the pack arrives with no state read', to: { pack: gated }, reference: 'in' },
            { name: 'a state that leaves the section out', to: { live: closed }, reference: 'out' },
            { name: 'the flag holds', to: { live: open }, reference: 'in' },
            { name: 'the flag falls', to: { live: closed }, reference: 'out' },
            { name: 'the state goes', to: { live: null }, reference: 'in' },
            { name: 'the pack goes', to: { pack: undefined }, reference: 'out' },
        ]);
        expect(walked).toBe(6);
    });
});
