import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { guardNotNull, type MapLandmark, type SpoilerLevel } from '@mabelguide/sdk';
import { useVisiblePins } from './useVisiblePins.js';
import { layoutLandmarks } from '../map/MapMarkers.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { cellMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-107: a pin group's badge counts only the pins the level draws. The panel can't show a
 * group in jsdom (no viewport size), so this runs the hook's pins through the group layout. */

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const GROUP_RADIUS = 50;

/* Six enemies on one spot: three in a cell that is explored, three in one that is not (a group
 * needs three). */
function groupSizes(level: SpoilerLevel): { sizes: number[]; singles: number } {
    const at = (id: string, cell: string): MapLandmark => pin(id, { kind: 'enemy', cell });
    const gameState = state({ position: null, flags: { a: true, b: false } });
    const map = cellMap(
        [at('a1', 'a'), at('a2', 'a'), at('a3', 'a'), at('b1', 'b'), at('b2', 'b'), at('b3', 'b')],
        ['a', 'b'],
    );
    const [layer] = map.layers;
    guardNotNull(layer, 'no layer');
    const props = mapPanelProps({
        gameState,
        mapConfig: map,
        mapOptions: { ...mapPanelProps().mapOptions, showEnemies: true },
    });
    const view3d = { layer, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 }, pivotY: 0 };
    const seen: { landmarks: readonly MapLandmark[] }[] = [];
    const Probe = () => {
        const pins = useVisiblePins(props, layer, {
            view3d,
            roomPolygons: [],
            isTiltedOrRotated: false,
        });
        seen.push(pins);
        return null;
    };
    const root = createRoot(document.createElement('div'));
    act(() => root.render(underSpoilers(<Probe />, scopeAt(level, { state: gameState }))));
    act(() => root.unmount());
    const pins = seen.at(-1);
    guardNotNull(pins, 'the hook did not render');
    const { clusters, singles } = layoutLandmarks({
        landmarks: pins.landmarks.filter(lm => lm.kind === 'enemy'),
        view: view3d,
        categories: [],
        isSpotlit: () => false,
        art: { activeObjectives: [] },
        grouping: { radius: GROUP_RADIUS },
    });
    return { sizes: clusters.map(c => c.ids.length), singles: singles.length };
}

describe('MAP-107: a pin group counts only the pins the level draws', () => {
    it('at "Only what I\'ve found" six pins in two cells make a group of 3', () => {
        expect(groupSizes('found')).toEqual({ sizes: [3], singles: 0 });
    });

    it('at "Only what is left" the cell reads masked, and the pins stay counted: a group of 6', () => {
        expect(groupSizes('left')).toEqual({ sizes: [6], singles: 0 });
    });

    it('at "Everything" the same pins make a group of 6', () => {
        expect(groupSizes('all')).toEqual({ sizes: [6], singles: 0 });
    });
});
