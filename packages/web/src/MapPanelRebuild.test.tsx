import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationMapConfig } from '@mabelguide/sdk';
import { MapPanel } from './map/MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { oneLayerMap, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';

/*
 * MAP-32: a map built on the player's PC that is rebuilt while the Map is open is redrawn from
 * the new build, without leaving the Map. On 2026-12-17 Symphony of the Night's maps were rebuilt
 * a minute after a deploy; the open Map kept the drawing it had fetched before (its URL never
 * changed), so the fog of the new build's cells showed only after going to Inventory and back.
 */

const OLD_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e"><path d="M10 10L30 10L30 20L10 20Z"/></g></svg>';
const NEW_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g fill="#13263e"><path data-cell="hall" d="M10 10L30 10L30 20L10 20Z"/>' +
    '<path data-cell="tower" d="M60 60L80 60L80 80L60 80Z"/></g></svg>';

/* a layer the PC built: its drawing under /local-assets, as mergeLocalAssets points it */
function builtMap(): LocationMapConfig {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return {
        ...map,
        layers: [
            {
                ...layer,
                svg: '/local-assets/game/maps/castle.svg',
                exploredWhen: { hall: { flag: 'hall' }, tower: { flag: 'tower' } },
            },
        ],
    };
}

const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => {});
};

describe('MAP-32: a map rebuilt while it is open', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('MAP-32: redraws from the new build when the local assets change', async () => {
        let drawing = OLD_SVG;
        const fetched: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                fetched.push(url);
                return Promise.resolve(new Response(drawing, { status: 200 }));
            }),
        );
        const gameState = state({ position: null, flags: { hall: true, tower: false } });
        const scope = scopeAt('left', { state: gameState });
        const panel = (rev: string) =>
            underSpoilers(
                <MapPanel {...props({ mapConfig: builtMap(), gameState, localAssetsRev: rev })} />,
                scope,
            );
        const r = render(panel('rev1'));
        await settle();
        expect(r.container.querySelector('g.map-unexplored [data-cell="tower"]')).toBeNull();

        drawing = NEW_SVG;
        r.rerender(panel('rev2'));
        await settle();
        expect(
            r.container.querySelector('g.map-unexplored [data-cell="tower"]'),
            `fetched ${fetched.join(', ')}`,
        ).not.toBeNull();
    });
});
