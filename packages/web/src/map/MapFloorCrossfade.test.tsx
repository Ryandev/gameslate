import { act } from 'react';
import type { LocationMapConfig, NavGraph, NavLink, Position3D } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { FADE_MS } from '../hooks/useFloorCrossfade.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';

/*
 * MAP-333 to MAP-335: through the whole panel, tapping to the floor above fades it in over the
 * floor left, with #596's tags drawn outside both layers (so at full strength all the while).
 * Two floors of one frame; Floor 1's stairs at x=90 climb to Floor 2, which has a door back.
 */

const FRAME: [number, number, number, number, number, number] = [1, 0, 0, 0, 1, 0];

function twoFloors(): LocationMapConfig {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return {
        ...map,
        hysteresisMs: 0,
        layers: [
            { ...layer, id: 'f1', name: 'Floor 1', yRange: [-5, 5], affine: FRAME },
            { ...layer, id: 'f2', name: 'Floor 2', yRange: [5, 15], affine: FRAME },
        ],
    };
}
const link = (x: number, toLayer: string): NavLink => ({
    from: 0,
    to: 0,
    a: [x, 40],
    b: [x, 60],
    kind: 'door',
    toLayer,
    dest: [x, 50],
});
const graph = (floor: number, links: NavLink[]): NavGraph => ({
    schemaVersion: 1,
    areas: [{ floor, loops: [[0, 0, 100, 0, 100, 100, 0, 100]] }],
    links,
});
const GRAPHS: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(70, 'f1')]),
};

const settle = (ms = 80) => act(() => new Promise(resolve => setTimeout(resolve, ms)));
const shownFloor = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.fl-btn.active')?.textContent;

async function openOnFloorOne() {
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
            const id = /navs\/([^./]+)\.json/.exec(url)?.[1];
            const what = id ? GRAPHS[id] : undefined;
            return Promise.resolve(
                what === undefined ? new Response('', { status: 404 }) : Response.json(what),
            );
        }),
    );
    const at: Position3D = { x: 50, y: 0, z: 50, headingDeg: 0 };
    const props = mapPanelProps({
        mapConfig: twoFloors(),
        localNavs: new Set(['f1', 'f2']),
        positionRef: { current: at },
        yCoord: 0,
    });
    const r = render(<MapPanel {...props} />);
    await settle();
    return r;
}

/* jsdom draws no picture; these say they are drawn, so the fade starts at once (MAP-437) */
Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    configurable: true,
    get: () => true,
});

describe('MapPanel crossfades between floors', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-335: tapping a floor holds the one left under the new one, then lets it go', async () => {
        const r = await openOnFloorOne();
        expect(r.container.querySelector('.map-floor-layer.is-leaving')).toBeNull();
        const tab = [...r.container.querySelectorAll<HTMLElement>('button.fl-btn')].find(
            b => b.textContent === 'Floor 2',
        );
        act(() => tab?.click());
        expect(shownFloor(r)).toBe('Floor 2');
        expect(r.container.querySelector('.map-floor-layer.is-leaving')).not.toBeNull();
        await settle(FADE_MS + 60);
        expect(r.container.querySelector('.map-floor-layer.is-leaving')).toBeNull();
    });

    it('MAP-335: the way-between-floors tags are in neither fading layer, so show at full strength', async () => {
        const r = await openOnFloorOne();
        const tag = r.container.querySelector<HTMLElement>('.map-floor-exit');
        act(() => tag?.click());
        await settle(0);
        expect(r.container.querySelector('.map-floor-layer.is-leaving')).not.toBeNull();
        const tags = [...r.container.querySelectorAll('.map-floor-exit')];
        expect(tags.map(t => t.getAttribute('aria-label'))).toEqual(['To Floor 1']);
        expect(tags.every(t => t.closest('.map-floor-layer') === null)).toBe(true);
    });
});
