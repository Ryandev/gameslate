import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import { render } from '../testing/render.js';
import type { MapOptions } from './map-types.js';
import { MapOptionsPopover } from './MapOptions.js';

/* MAP-394: Map Options' "Mark where Next is" switch. */

function popover(hasNextMark: boolean | undefined) {
    const changes: MapOptions[] = [];
    const ui = render(
        <MapOptionsPopover
            options={mapOptionsFromSaved({})}
            onChange={next => changes.push(next)}
            modes={[]}
            hasPlaceNames={false}
            hasNextMark={hasNextMark}
            markedPinCount={0}
            onResetMarkedPins={() => {}}
            onClose={() => {}}
            categories={[]}
            onToggleCategory={() => {}}
            cellLists={[]}
            onToggleCellList={() => {}}
        />,
    );
    const row = [...ui.container.querySelectorAll<HTMLElement>('button.opt-row-btn')].find(b =>
        b.textContent.startsWith('Mark where Next is'),
    );
    return { row, changes };
}

describe('MAP-394: Map Options’ "Mark where Next is"', () => {
    it('is on for a device that never saved it, and off once saved off', () => {
        expect(mapOptionsFromSaved({}).showNextMark).toBe(true);
        expect(mapOptionsFromSaved({ showNextMark: false }).showNextMark).toBe(false);
        expect(mapOptionsFromSaved({ showNextMark: 'no' }).showNextMark).toBe(true);
    });

    it('is a ticked switch where the game has a walkthrough, and turns off when tapped', () => {
        const { row, changes } = popover(true);
        expect(row?.querySelector('.switch.on')).not.toBeNull();
        act(() => row?.click());
        expect(changes[0]?.showNextMark).toBe(false);
    });

    it('is not offered where the game has no walkthrough', () => {
        expect(popover(undefined).row).toBeUndefined();
        expect(popover(false).row).toBeUndefined();
    });
});
