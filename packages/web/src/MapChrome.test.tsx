import { describe, expect, it, vi } from 'vitest';
import { CameraTools, MapOptionsPopover } from './MapChrome.js';
import { mapOptionsFromSaved } from './prefs.js';
import { render } from './testing/render.js';

/* MAP-28: the picture / line plan switch says "Drawn" and "Outline" in every game. */

function tools(showRendered3d: boolean) {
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
            zoomPct={100}
            onZoom={() => {}}
            onResetView={() => {}}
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

    it('Map Options names the default "Drawn map"', () => {
        const ui = render(
            <MapOptionsPopover
                options={mapOptionsFromSaved({})}
                onChange={() => {}}
                hasLocalMaps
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
    it('MAP-29: named "<list> left", off until turned on, and turned by a tap', () => {
        const turned: Array<[string, boolean]> = [];
        const ui = render(
            <MapOptionsPopover
                options={mapOptionsFromSaved({})}
                onChange={() => {}}
                hasLocalMaps={false}
                markedPinCount={0}
                onResetMarkedPins={() => {}}
                onClose={() => {}}
                categories={[]}
                onToggleCategory={() => {}}
                cellLists={[{ id: 'rooms', title: 'Rooms', shown: false }]}
                onToggleCellList={(id, shown) => turned.push([id, shown])}
            />,
        );
        const row = ui.button('Rooms left');
        if (!row) throw new Error('no "Rooms left" row');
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
