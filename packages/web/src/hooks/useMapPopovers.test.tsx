import type { MapLayer } from '@mabelguide/sdk';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { reloadIsHeld } from '../session/reloadHold.js';
import { useMapPopovers, type MapPopoverDeps } from './useMapPopovers.js';

const layer = { id: 'ground', affine: [1, 0, 0, 0, 1, 0] } as unknown as MapLayer;

function deps(): MapPopoverDeps {
    return {
        locationId: 'loc',
        gameState: null,
        manualDoneForGame: new Set<string>(),
        pinRules: [],
        optionsOpen: false,
        onToggleOptions: vi.fn(),
        onDismissNudgeCard: vi.fn(),
        onUpsertCustomPin: vi.fn(),
        getSpotHint: () => null,
        positionRef: { current: null },
        view: { layer, vbW: 200, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 },
        playerLayer: layer,
        tilted: false,
        viewBox: [200, 100],
        viewportElRef: { current: null },
        stageCenterPoint: () => ({ u: 100, v: 50 }),
        nudgeHighlight: null,
        destination: () => null,
    };
}

describe('a note being written on the map', () => {
    it('SHELL-65: holds a page reload while the editor is open, focused or not, and lets go on close', () => {
        const { result, unmount } = renderHook(() => useMapPopovers(deps()));
        expect(reloadIsHeld()).toBe(false);
        act(() => result.current.openNoteDraftAtUv(10, 10));
        expect(reloadIsHeld()).toBe(true);
        act(() => result.current.setNoteDraft(null));
        expect(reloadIsHeld()).toBe(false);
        act(() => result.current.openNoteDraftAtUv(10, 10));
        unmount();
        expect(reloadIsHeld()).toBe(false);
    });
});
