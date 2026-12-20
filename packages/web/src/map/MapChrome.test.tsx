import { describe, expect, it, vi } from 'vitest';
import { CameraTools } from './MapChrome.js';
import { MapOptionsPopover } from './MapOptions.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import type { MapOptions } from './map-types.js';
import { render } from '../testing/render.js';

/* MAP-28: the picture / line plan switch says "Drawn" and "Outline" in every game. */

function tools(showRendered3d: boolean, zoomPct = 100, onResetView = () => {}) {
    return render(
        <CameraTools
            hasMeshLayer={false}
            isTiltedOrRotated={false}
            angles={{ yawDeg: 0, pitchDeg: 90 }}
            setAngles={() => {}}
            hasRenderedLayer
            showRendered3d={showRendered3d}
            onToggleRendered={vi.fn()}
            follow={false}
            onToggleFollow={() => {}}
            zoomPct={zoomPct}
            onResetView={onResetView}
        />,
    );
}

describe('the Drawn / Outline switch (MAP-28)', () => {
    it.each([
        [true, 'Drawn'],
        [false, 'Outline'],
    ])('with the picture shown %s, the switch reads %s', (shown, label) => {
        const ui = tools(shown);
        expect(ui.button(label)).toBeDefined();
        expect(ui.text()).not.toMatch(/3D|Line/);
    });

    it('MAP-43: the tools hold no + and − zoom buttons', () => {
        const names = [...tools(true).container.querySelectorAll('button')].map(
            b => b.getAttribute('aria-label') ?? b.textContent,
        );
        expect(names).toEqual(['Drawn', 'Follow']);
    });

    it('MAP-43: zoomed, the readout says it goes back to the whole map, and does', () => {
        const reset = vi.fn();
        const ui = tools(true, 250, reset);
        const names = [...ui.container.querySelectorAll('button')].map(
            b => b.getAttribute('aria-label') ?? b.textContent,
        );
        expect(names).toEqual(['Drawn', 'Follow', '2.5×: back to the whole map']);
        const readout = ui.button('2.5×');
        expect(readout?.title).toMatch(/^Back to the whole map/);
        ui.click(readout);
        expect(reset).toHaveBeenCalledOnce();
    });

    it('Map Options names the default "Drawn map"', () => {
        const ui = render(
            <MapOptionsPopover
                options={mapOptionsFromSaved({})}
                onChange={() => {}}
                hasLocalMaps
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
        expect(ui.text()).toContain('Drawn map');
        expect(ui.text()).not.toContain('Illustrated 3D map');
    });
});

describe('MAP-29: a list of map cells is a Map Options switch', () => {
    it('MAP-29, MAP-33: named "Areas not explored", off until turned on, and turned by a tap', () => {
        const turned: Array<[string, boolean]> = [];
        const ui = render(
            <MapOptionsPopover
                options={mapOptionsFromSaved({})}
                onChange={() => {}}
                hasLocalMaps={false}
                hasPlaceNames={false}
                markedPinCount={0}
                onResetMarkedPins={() => {}}
                onClose={() => {}}
                categories={[]}
                onToggleCategory={() => {}}
                cellLists={[{ id: 'rooms', title: 'Rooms', shown: false }]}
                onToggleCellList={(id, shown) => turned.push([id, shown])}
            />,
        );
        const row = ui.button('Areas not explored');
        if (!row) throw new Error('no "Areas not explored" row');
        expect(row.querySelector('.chk.on')).toBeNull();
        row.click();
        expect(turned).toEqual([['rooms', true]]);
    });

    it('MAP-29: a device that never saved the switch has it off', () => {
        expect(mapOptionsFromSaved({}).cellsLeft).toBeUndefined();
        expect(mapOptionsFromSaved({ cellsLeft: { 'g:rooms': true } }).cellsLeft).toEqual({
            'g:rooms': true,
        });
        expect(mapOptionsFromSaved({ cellsLeft: 'yes' }).cellsLeft).toBeUndefined();
    });
});

/* MAP-33: Map Options keeps how the map is drawn apart from which pins show */
function popoverWith(over: Partial<Parameters<typeof MapOptionsPopover>[0]> = {}) {
    const changes: MapOptions[] = [];
    const ui = render(
        <MapOptionsPopover
            options={mapOptionsFromSaved({})}
            onChange={next => changes.push(next)}
            hasLocalMaps
            hasPlaceNames
            markedPinCount={0}
            onResetMarkedPins={() => {}}
            onClose={() => {}}
            categories={[{ id: 'rooms-unexplored', label: 'Rooms Not Explored', shown: true }]}
            onToggleCategory={() => {}}
            cellLists={[{ id: 'rooms', title: 'Rooms', shown: false }]}
            onToggleCellList={() => {}}
            {...over}
        />,
    );
    return { ui, changes };
}

/* each row's text under the heading it follows (tools/ui-check-place-names.mjs reads the same
 * in the running app) */
function rowsByHeading(container: HTMLElement): Record<string, string[]> {
    const groups: Record<string, string[]> = { '': [] };
    let heading = '';
    for (const el of container.querySelectorAll('.pop-subtitle, .opt-row-btn, .opt-slider-head')) {
        if (el.classList.contains('pop-subtitle')) {
            heading = el.textContent ?? '';
            groups[heading] = [];
        } else groups[heading]?.push(el.firstElementChild?.textContent ?? '');
    }
    return groups;
}

describe('MAP-33: Map Options in two groups, "Map view" and "POIs"', () => {
    it('MAP-33: the drawing switches under "Map view", the pin switches under "POIs"', () => {
        const { ui } = popoverWith();
        expect(rowsByHeading(ui.container)).toEqual({
            '': [],
            'Map view': [
                'Drawn map',
                'Area names',
                'Areas not explored',
                'Walked trail',
                'Two-finger rotate & 3D tilt',
                'Group nearby pins',
            ],
            POIs: [
                'Objective & item chests',
                'Secrets & collectibles',
                'Personal notes',
                'NPCs',
                'Enemies',
                'Entrances & warps',
                'Hide completed markers',
                'Rooms Not Explored',
            ],
        });
        expect(ui.text()).not.toMatch(/Show on map|Rooms left/i);
    });

    it('MAP-33: "Area names" is on for a device that never saved it, and a tap turns it off', () => {
        const { ui, changes } = popoverWith();
        const row = ui.button('Area names');
        if (!row) throw new Error('no "Area names" row');
        expect(row.querySelector('.chk.on')).not.toBeNull();
        ui.click(row);
        expect(changes.map(c => c.showPlaceNames)).toEqual([false]);
    });

    it('MAP-33: "Area names" is offered only on a floor that names its places', () => {
        expect(popoverWith({ hasPlaceNames: false }).ui.button('Area names')).toBeUndefined();
    });

    it('MAP-33: "Areas not explored" is offered only for a list of map cells', () => {
        const { ui } = popoverWith({ cellLists: [] });
        expect(ui.text()).not.toContain('Areas not explored');
    });

    it('MAP-33: with several lists of map cells, each switch names its list', () => {
        const turned: Array<[string, boolean]> = [];
        const { ui } = popoverWith({
            onToggleCellList: (id, shown) => turned.push([id, shown]),
            cellLists: [
                { id: 'rooms', title: 'Rooms', shown: false },
                { id: 'caves', title: 'Caves', shown: true },
            ],
        });
        expect(ui.button('Areas not explored: Rooms')).toBeDefined();
        ui.click(ui.button('Areas not explored: Caves'));
        expect(turned).toEqual([['caves', false]]);
    });

    it('MAP-33: "Area names" is saved per device, on unless saved off', () => {
        expect(mapOptionsFromSaved({}).showPlaceNames).toBe(true);
        expect(mapOptionsFromSaved({ showPlaceNames: false }).showPlaceNames).toBe(false);
        expect(mapOptionsFromSaved({ showPlaceNames: 'no' }).showPlaceNames).toBe(true);
    });
});

describe('MAP-33: the groups are read out as groups', () => {
    it('MAP-33: each group is labelled by its heading', () => {
        const { ui } = popoverWith();
        const groups = [...ui.container.querySelectorAll('[role="group"]')].map(g => {
            const id = g.getAttribute('aria-labelledby') ?? '';
            return ui.container.querySelector(`[id="${id}"]`)?.textContent;
        });
        expect(groups).toEqual(['Map view', 'POIs']);
    });
});
