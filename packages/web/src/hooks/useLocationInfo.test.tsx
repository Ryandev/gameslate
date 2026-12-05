import type { GameState } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useLocationInfo } from './useLocationInfo.js';

const state: GameState = {
    phase: 'menu',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'menus',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

describe('useLocationInfo title', () => {
    /* a game whose registry entry hasn't loaded, or doesn't exist, is still named by its pack */
    it('names the game by its pack when there is no manifest', () => {
        const hook = renderHook(() => useLocationInfo(null, state, 'Doom 64'));
        expect(hook.result.current.locationTitle).toBe('Doom 64');
        hook.unmount();
    });

    it("prefers the registry's title to the pack's", () => {
        const manifest = { title: 'Doom 64 (registry)', locations: {} };
        const hook = renderHook(() => useLocationInfo(manifest as never, state, 'Doom 64'));
        expect(hook.result.current.locationTitle).toBe('Doom 64 (registry)');
        hook.unmount();
    });

    it('says GameSlate with neither', () => {
        const hook = renderHook(() => useLocationInfo(null, state));
        expect(hook.result.current.locationTitle).toBe('GameSlate');
        hook.unmount();
    });
});
