import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import type { MapOptions } from './map-types.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap } from '../testing/fixtures.js';

/* MAP-591, MAP-592 in the mounted panel: the bottom button and Map Options' rows alike */

const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<path stroke="#ffffff" fill="none" d="M10 10L30 10L30 25L22 40"/></svg>';
const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => {});
};

async function mount(opensAs: MapLayer['opensAs'], optionsOpen = false) {
    const changed = vi.fn<(next: MapOptions) => void>();
    const map = oneLayerMap([], 'hall');
    const props = mapPanelProps();
    const ui = render(
        <MapPanel
            {...props}
            mapConfig={{ ...map, layers: map.layers.map(l => ({ ...l, opensAs })) }}
            localMapLayers={new Set(map.layers.map(l => l.id))}
            mapOptions={{ ...props.mapOptions, mapMode: 'render' }}
            onChangeMapOptions={changed}
            optionsOpen={optionsOpen}
        />,
    );
    await settle();
    return { ui, last: () => changed.mock.lastCall?.[0] };
}

describe('MAP-591, MAP-592: the switch on a map that opens in Outline', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(SVG, { status: 200 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-591, MAP-592: reads Outline with Render saved, and a tap changes that pick alone', async () => {
        const { ui, last } = await mount('outline');
        ui.click(ui.button('Outline'));
        expect(last()).toMatchObject({ mapMode: 'render', outlineFirstMode: 'hybrid' });
    });

    it('MAP-592: any other map reads the pick saved, and a tap changes no other', async () => {
        const { ui, last } = await mount(undefined);
        ui.click(ui.button('Render'));
        expect(last()).toMatchObject({ mapMode: 'outline' });
        expect(last()).not.toHaveProperty('outlineFirstMode');
    });

    it('MAP-592: Map Options ticks and changes the same pick', async () => {
        const { ui, last } = await mount('outline', true);
        const row = (label: string) =>
            [
                ...ui.container.querySelectorAll<HTMLElement>('.panel-config-pop [role="switch"]'),
            ].find(e => e.textContent?.trim() === label);
        expect(row('Outline')?.getAttribute('aria-checked')).toBe('true');
        expect(row('Render')?.getAttribute('aria-checked')).toBe('false');
        ui.click(row('Render'));
        expect(last()).toMatchObject({ mapMode: 'render', outlineFirstMode: 'render' });
    });
});
