import { act } from 'react';
import type { LocationMapConfig, NavGraph, NavLink, SpoilerLevel } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { oneLayerMap, state } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/*
 * MAP-581: Mapville's first floor has a door scribbled shut and open (`drawnWhen`) and nothing
 * the level holds back. Its stairs name no cell: the layer hides cells for its picture, but spoilers
 * hold nothing back, so the stairs are marked at every level (MAP-350 holds back only by
 * `exploredWhen` and `secretWhen`).
 */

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
    areas: [{ floor: floor * 10, loops: [[0, 0, 100, 0, 100, 100, 0, 100]] }],
    links,
});
const GRAPHS: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(70, 'f1')]),
};

function mapville(hold: 'drawnWhen' | 'exploredWhen'): LocationMapConfig {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    const marks =
        hold === 'drawnWhen'
            ? { drawnWhen: { door_open: { flag: 'doorOpen' } } }
            : { exploredWhen: { hall: { flag: 'seen' } } };
    return {
        ...map,
        hysteresisMs: 0,
        layers: [
            { ...layer, id: 'f1', name: 'Floor 1', yRange: [-5, 5], ...marks },
            { ...layer, id: 'f2', name: 'Floor 2', yRange: [5, 15] },
        ],
    };
}

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 80)));

async function exitsAt(level: SpoilerLevel, hold: 'drawnWhen' | 'exploredWhen') {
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
    const gameState = state({ position: null });
    const props = mapPanelProps({
        mapConfig: mapville(hold),
        gameState,
        localNavs: new Set(['f1', 'f2']),
        positionRef: { current: { x: 50, y: 0, z: 50, headingDeg: 0 } },
        yCoord: 0,
    });
    const r = render(underSpoilers(<MapPanel {...props} />, scopeAt(level, { state: gameState })));
    await settle();
    return [...r.container.querySelectorAll('.map-floor-exit')].map(t =>
        t.getAttribute('aria-label'),
    );
}

describe('MAP-581: a floor that only has drawnWhen holds no way back', () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each<SpoilerLevel>(['found', 'left', 'all'])(
        'level %s: the stairs that name no cell are marked',
        async level => {
            expect(await exitsAt(level, 'drawnWhen')).toEqual(['Up to Floor 2']);
        },
    );

    it('is not what holds them back: a floor with exploredWhen still does, at level 1', async () => {
        expect(await exitsAt('found', 'exploredWhen')).toEqual([]);
    });
});
