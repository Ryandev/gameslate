import { ReferenceSectionSchema, type GameState, type PackData } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { state } from '../testing/fixtures.js';
import { renderHook } from '../testing/renderHook.js';
import type { PanelId } from '../settings/appConfig.js';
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

describe('usePanelNav: a tab the player chose stays while it is offered (#562)', () => {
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
    const closed = state({ flags: { open: false } });
    const open = state({ flags: { open: true } });
    const open2 = state({ flags: { open: true, other: true } });

    type Config = { pack: PackData | undefined; notes: boolean; live: GameState | null };
    /* what a step leaves: which of the two tabs that come and go are offered, the tab in front,
     * and the pick saved (a fallback moves the screen only, never the saved pick) */
    interface Step {
        name: string;
        to?: Partial<Config>;
        /** the player taps this tab once the step's change has arrived */
        pick?: PanelId;
        map: boolean;
        reference: boolean;
        front: PanelId;
    }

    function walk(start: Config, first: PanelId, steps: Step[]) {
        const now = { ...start };
        const hook = renderHook(() => usePanelNav(now.pack, now.notes, now.live));
        act(() => hook.result.current.setActivePanel(first));
        let saved: PanelId = first;
        for (const step of steps) {
            Object.assign(now, step.to);
            hook.rerender();
            if (step.pick) {
                const pick = step.pick;
                act(() => hook.result.current.setActivePanel(pick));
                saved = pick;
            }
            const { enabledPanels, activePanel } = hook.result.current;
            expect(enabledPanels.includes('map'), `${step.name}: Map offered`).toBe(step.map);
            expect(enabledPanels.includes('reference'), `${step.name}: Reference offered`).toBe(
                step.reference,
            );
            expect(activePanel, `${step.name}: the tab in front`).toBe(step.front);
            expect(localStorage.getItem(STORAGE_KEYS.activePanel), `${step.name}: saved`).toBe(
                saved,
            );
        }
        hook.unmount();
        return steps.at(-1)?.front;
    }

    it('stays on the Map while it is offered, falls back when it goes, and a later pick sticks', () => {
        expect(
            walk({ pack: withMap, notes: false, live: null }, 'map', [
                { name: 'start', map: true, reference: false, front: 'map' },
                {
                    name: 'a state arrives',
                    to: { live: closed },
                    map: true,
                    reference: false,
                    front: 'map',
                },
                {
                    name: 'the notes are built',
                    to: { notes: true },
                    map: true,
                    reference: false,
                    front: 'map',
                },
                {
                    name: 'the state changes',
                    to: { live: open },
                    map: true,
                    reference: false,
                    front: 'map',
                },
                {
                    name: 'the map goes',
                    to: { pack: noMap },
                    map: false,
                    reference: false,
                    front: 'inventory',
                },
                {
                    name: 'the player picks Missions',
                    pick: 'missions',
                    map: false,
                    reference: false,
                    front: 'missions',
                },
                {
                    name: 'the map returns',
                    to: { pack: withMap },
                    map: true,
                    reference: false,
                    front: 'missions',
                },
                {
                    name: 'the state changes again',
                    to: { live: closed },
                    map: true,
                    reference: false,
                    front: 'missions',
                },
            ]),
        ).toBe('missions');
    });

    it('stays on Reference while it is offered (notes built), falls back, and a later pick sticks', () => {
        expect(
            walk({ pack: withNotes, notes: true, live: null }, 'reference', [
                { name: 'start', map: true, reference: true, front: 'reference' },
                {
                    name: 'a state arrives',
                    to: { live: open },
                    map: true,
                    reference: true,
                    front: 'reference',
                },
                {
                    name: 'the state changes',
                    to: { live: open2 },
                    map: true,
                    reference: true,
                    front: 'reference',
                },
                {
                    name: 'the notes go',
                    to: { notes: false },
                    map: true,
                    reference: false,
                    front: 'map',
                },
                {
                    name: 'the player picks Missions',
                    pick: 'missions',
                    map: true,
                    reference: false,
                    front: 'missions',
                },
                {
                    name: 'the notes are built',
                    to: { notes: true },
                    map: true,
                    reference: true,
                    front: 'missions',
                },
            ]),
        ).toBe('missions');
    });

    it('stays on a when-gated Reference while its flag holds, and the fallback is the first tab, not the pick', () => {
        expect(
            walk({ pack: gated, notes: false, live: open }, 'reference', [
                { name: 'start', map: true, reference: true, front: 'reference' },
                {
                    name: 'the flag holds on a new state',
                    to: { live: open2 },
                    map: true,
                    reference: true,
                    front: 'reference',
                },
                {
                    name: 'the flag falls',
                    to: { live: closed },
                    map: true,
                    reference: false,
                    front: 'map',
                },
                {
                    name: 'the flag holds again',
                    to: { live: open },
                    map: true,
                    reference: true,
                    front: 'map',
                },
                {
                    name: 'the player picks Reference',
                    pick: 'reference',
                    map: true,
                    reference: true,
                    front: 'reference',
                },
                {
                    name: 'the state goes',
                    to: { live: null },
                    map: true,
                    reference: true,
                    front: 'reference',
                },
                {
                    name: 'the pack goes',
                    to: { pack: undefined },
                    map: true,
                    reference: false,
                    front: 'map',
                },
            ]),
        ).toBe('map');
    });

    it('stays on Missions through every change the Map and Reference make', () => {
        expect(
            walk({ pack: undefined, notes: false, live: null }, 'missions', [
                { name: 'start', map: true, reference: false, front: 'missions' },
                {
                    name: 'a pack with notes arrives',
                    to: { pack: withNotes },
                    map: true,
                    reference: false,
                    front: 'missions',
                },
                {
                    name: 'the notes are built',
                    to: { notes: true },
                    map: true,
                    reference: true,
                    front: 'missions',
                },
                {
                    name: 'the map goes',
                    to: { pack: noMap },
                    map: false,
                    reference: false,
                    front: 'missions',
                },
                {
                    name: 'a gated pack arrives',
                    to: { pack: gated, live: closed },
                    map: true,
                    reference: false,
                    front: 'missions',
                },
                {
                    name: 'the flag holds',
                    to: { live: open },
                    map: true,
                    reference: true,
                    front: 'missions',
                },
            ]),
        ).toBe('missions');
    });

    it('stays on Inventory through the same changes, a pack without a map included', () => {
        expect(
            walk({ pack: undefined, notes: false, live: null }, 'inventory', [
                { name: 'start', map: true, reference: false, front: 'inventory' },
                {
                    name: 'a pack without a map arrives',
                    to: { pack: noMap },
                    map: false,
                    reference: false,
                    front: 'inventory',
                },
                {
                    name: 'a pack with notes arrives',
                    to: { pack: withNotes, notes: true },
                    map: true,
                    reference: true,
                    front: 'inventory',
                },
                {
                    name: 'the notes go',
                    to: { notes: false },
                    map: true,
                    reference: false,
                    front: 'inventory',
                },
            ]),
        ).toBe('inventory');
    });
});
