import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS, type PanelId } from '../settings/appConfig.js';
import type { TabRules } from '../settings/tabs-shown.js';
import { renderHook } from '../testing/renderHook.js';
import { useDevicePrefs } from './useDevicePrefs.js';
import { usePanelNav } from './usePanelNav.js';

describe('usePanelNav with tabs hidden on the device (#316)', () => {
    afterEach(() => localStorage.clear());

    it('SETTINGS-865: hiding the tab in front moves to the first tab left; showing it again keeps the choice', () => {
        localStorage.setItem(STORAGE_KEYS.activePanel, 'inventory');
        let rules: TabRules = { hidden: [], aiSetUp: true };
        const hook = renderHook(() => usePanelNav(undefined, false, null, rules));
        expect(hook.result.current.activePanel).toBe('inventory');
        rules = { hidden: ['inventory', 'map'], aiSetUp: true };
        hook.rerender();
        expect(hook.result.current.enabledPanels).toEqual(['missions', 'chat']);
        expect(hook.result.current.activePanel).toBe('missions');
        /* offered is what the game has, so the Tabs page keeps its row for the hidden ones */
        expect(hook.result.current.offeredPanels).toEqual(['map', 'inventory', 'missions', 'chat']);
        hook.unmount();
    });

    it('SETTINGS-866: Chat shows by itself once an AI is set up, unless the player hid it', () => {
        let rules: TabRules = { hidden: [], aiSetUp: false };
        const hook = renderHook(() => usePanelNav(undefined, false, null, rules));
        expect(hook.result.current.enabledPanels).not.toContain('chat');
        rules = { hidden: [], aiSetUp: true };
        hook.rerender();
        expect(hook.result.current.enabledPanels).toContain('chat');
        rules = { hidden: ['chat'], aiSetUp: true };
        hook.rerender();
        expect(hook.result.current.enabledPanels).not.toContain('chat');
        hook.unmount();
    });

    it('SETTINGS-866: with Chat in front when the AI goes, the front moves off it', () => {
        localStorage.setItem(STORAGE_KEYS.activePanel, 'chat');
        let rules: TabRules = { hidden: [], aiSetUp: true };
        const hook = renderHook(() => usePanelNav(undefined, false, null, rules));
        expect(hook.result.current.activePanel).toBe('chat');
        rules = { hidden: [], aiSetUp: false };
        hook.rerender();
        expect(hook.result.current.activePanel).toBe('map');
        hook.unmount();
    });
});

describe('the hidden tabs, saved on the device (#316)', () => {
    afterEach(() => localStorage.clear());

    it('SETTINGS-863: a switch saves the choice, and a new load reads it back', () => {
        const first = renderHook(() => useDevicePrefs());
        expect(first.result.current.hiddenTabs).toEqual([]);
        act(() => first.result.current.toggleTab('inventory'));
        act(() => first.result.current.toggleTab('chat'));
        expect(first.result.current.hiddenTabs).toEqual(['inventory', 'chat']);
        expect(localStorage.getItem(STORAGE_KEYS.hiddenTabs)).toBe('["inventory","chat"]');
        first.unmount();
        const next = renderHook(() => useDevicePrefs());
        expect(next.result.current.hiddenTabs).toEqual(['inventory', 'chat']);
        act(() => next.result.current.toggleTab('inventory'));
        expect(next.result.current.hiddenTabs).toEqual(['chat']);
        next.unmount();
    });

    it('SETTINGS-863: an unreadable or foreign saved value means nothing is hidden', () => {
        const cases: [string, PanelId[]][] = [
            ['not json', []],
            ['{"map":true}', []],
            ['["tv"]', []],
        ];
        for (const [saved, want] of cases) {
            localStorage.setItem(STORAGE_KEYS.hiddenTabs, saved);
            const hook = renderHook(() => useDevicePrefs());
            expect(hook.result.current.hiddenTabs).toEqual(want);
            hook.unmount();
        }
    });
});
