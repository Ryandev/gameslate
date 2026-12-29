import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MapOptionsPopover } from './map/MapOptions.js';
import { GROUP_BELOW_ZOOM, groupTapZoom } from './map/map-clusters.js';
import { pinGrouping } from './map/MapPanelParts.js';
import type { MapOptions } from './map/map-types.js';
import { mapOptionsFromSaved } from './settings/prefs.js';
import { render } from './testing/render.js';

/* Pin groups: the player's threshold (Map Options), and what a tap on a group does. */

function view(zoomPct: number) {
    const centerOnMapPoint = vi.fn();
    const v = {
        hudState: { zoomPct, follow: false, offMiddle: false },
        camera: {
            geomRef: { current: { stW: 400, stH: 800, vpW: 400, vpH: 800 } },
            centerOnMapPoint,
        },
        view3d: { vbW: 1000 },
    } as unknown as Parameters<typeof pinGrouping>[0];
    return { v, centerOnMapPoint };
}

describe('pinGrouping', () => {
    it.each([
        [100, 2, true],
        [190, 2, true],
        [200, 2, false],
        [170, 1.45, false],
        [100, GROUP_BELOW_ZOOM.min, false],
    ])('at %d%% with groups below %d×: grouped %s', (zoomPct, belowZoom, grouped) => {
        expect(pinGrouping(view(zoomPct).v, belowZoom) !== null).toBe(grouped);
    });

    it('a tap on a group zooms past the threshold, so the group opens up', () => {
        for (const belowZoom of [1.25, 2, 4]) {
            const { v, centerOnMapPoint } = view(100);
            pinGrouping(v, belowZoom)?.onZoomTo(10, 20);
            const zoom: unknown = centerOnMapPoint.mock.calls[0]?.[2];
            expect(zoom).toBe(groupTapZoom(belowZoom));
            expect(pinGrouping(view(groupTapZoom(belowZoom) * 100).v, belowZoom)).toBeNull();
        }
    });
});

describe('saved grouping threshold', () => {
    it('defaults to 2× and keeps a saved value in range', () => {
        expect(mapOptionsFromSaved({}).groupPinsBelowZoom).toBe(2);
        expect(mapOptionsFromSaved({ groupPinsBelowZoom: 3.5 }).groupPinsBelowZoom).toBe(3.5);
    });

    it.each([0.5, 9, 'big', null])('an out-of-range saved value (%j) gets the default', raw => {
        expect(mapOptionsFromSaved({ groupPinsBelowZoom: raw }).groupPinsBelowZoom).toBe(2);
    });
});

describe('Map Options grouping slider', () => {
    function popover(groupPinsBelowZoom: number) {
        const onChange = vi.fn<(next: MapOptions) => void>();
        const ui = render(
            <MapOptionsPopover
                options={{ ...mapOptionsFromSaved({}), groupPinsBelowZoom }}
                onChange={onChange}
                modes={[]}
                hasPlaceNames={false}
                markedPinCount={0}
                onResetMarkedPins={() => {}}
                onClose={() => {}}
                categories={[]}
                onToggleCategory={() => {}}
                cellLists={[]}
                onToggleCellList={() => {}}
            />,
        );
        const slider = ui.container.querySelector<HTMLInputElement>('input[type="range"]');
        if (!slider) throw new Error('no slider');
        return { ui, onChange, slider };
    }

    it('shows the threshold, and Off at the minimum', () => {
        expect(popover(2).ui.text()).toContain('below 2×');
        expect(popover(1).ui.text()).toContain('Off');
    });

    it('saves a new threshold, keeping the other options', () => {
        const { onChange, slider } = popover(2);
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                slider,
                '3.25',
            );
            slider.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(onChange).toHaveBeenCalledWith({
            ...mapOptionsFromSaved({}),
            groupPinsBelowZoom: 3.25,
        });
    });
});
