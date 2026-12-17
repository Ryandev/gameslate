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
            />,
        );
        expect(ui.text()).toContain('Drawn map');
        expect(ui.text()).not.toContain('Illustrated 3D map');
    });
});
