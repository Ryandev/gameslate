import { act } from 'react';
import type { LocationMapConfig, NavGraph, NavLink, Position3D } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIT_END_MS } from '../hooks/useFloorTags.js';
import { MapPanel } from './MapPanel.js';
import { FloorExitTags } from './MapFloorTags.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { state } from '../testing/fixtures.js';

/*
 * MAP-450, MAP-451: after a tap on a floor's tag, the tag at the other end of that way on the new
 * floor is lit for a moment. Two floors over one 100-square room; Floor 1's stairs at x=90 climb to
 * Floor 2, whose door back is at x=70 and whose two holes to Floor 1 are far at x=20.
 */

function twoFloors(): LocationMapConfig {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return {
        ...map,
        hysteresisMs: 0,
        layers: [
            { ...layer, id: 'f1', name: 'Floor 1', yRange: [-5, 5] },
            { ...layer, id: 'f2', name: 'Floor 2', yRange: [5, 15] },
        ],
    };
}
const link = (x: number, toLayer: string, over: Partial<NavLink> = {}): NavLink => ({
    from: 0,
    to: 0,
    a: [x, 40],
    b: [x, 60],
    kind: 'door',
    toLayer,
    dest: [x, 50],
    ...over,
});
const graph = (floor: number, links: NavLink[]): NavGraph => ({
    schemaVersion: 1,
    areas: [{ floor: floor * 10, loops: [[0, 0, 100, 0, 100, 100, 0, 100]] }],
    links,
});
const WITH_WAY_BACK: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(70, 'f1'), link(20, 'f1', { kind: 'drop', cell: 'hall' })]),
};
const NO_WAY_BACK: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, []),
};
/* two ways back close enough to be one tag */
const MERGED: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(70, 'f1'), link(71, 'f1')]),
};
/* the nearest way back names a room the level holds back */
const HELD_WITH_FARTHER: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [
        link(70, 'f1', { cell: 'vault' }),
        link(20, 'f1', { kind: 'drop', cell: 'hall' }),
    ]),
};
const HELD_NEAREST: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(70, 'f1', { cell: 'vault' })]),
};

function serve(graphs: Record<string, NavGraph>) {
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
            const id = /navs\/([^./]+)\.json/.exec(url)?.[1];
            const what = id ? graphs[id] : undefined;
            return Promise.resolve(
                what === undefined ? new Response('', { status: 404 }) : Response.json(what),
            );
        }),
    );
}
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 80)));

async function open(over: { level?: 'found' | 'all'; secret?: boolean } = {}) {
    const at: Position3D = { x: 50, y: 0, z: 50, headingDeg: 0 };
    const gameState = state({ position: null });
    const map = twoFloors();
    const mapConfig = over.secret
        ? {
              ...map,
              layers: map.layers.map(l =>
                  l.id === 'f2' ? { ...l, secretWhen: { vault: { flag: 'vault' } } } : l,
              ),
          }
        : map;
    const props = mapPanelProps({
        mapConfig,
        gameState,
        localNavs: new Set(['f1', 'f2']),
        positionRef: { current: at },
        yCoord: 0,
    });
    const r = render(
        underSpoilers(<MapPanel {...props} />, scopeAt(over.level ?? 'all', { state: gameState })),
    );
    await settle();
    return r;
}
type Rendered = Awaited<ReturnType<typeof open>>;
const anchors = (r: Rendered) => [
    ...r.container.querySelectorAll<HTMLElement>('.map-floor-anchor'),
];
/* where each lit tag stands, as a share of the width of the map: the way at x=70 is "70%" */
const litAt = (r: Rendered) =>
    anchors(r)
        .filter(t => t.classList.contains('is-lit'))
        .map(t => t.style.left);
const shown = (r: Rendered) => r.container.querySelector('.fl-btn.active')?.textContent;
const tapTag = async (r: Rendered, selector = '.map-floor-exit', clock = false) => {
    act(() => r.container.querySelector<HTMLElement>(selector)?.click());
    if (clock) await act(() => vi.advanceTimersByTimeAsync(80));
    else await settle();
};
const press = async (r: Rendered, floor: string, clock = false) => {
    const button = [...r.container.querySelectorAll<HTMLElement>('.fl-btn')]
        .filter(b => b.textContent === floor)
        .pop();
    act(() => button?.click());
    if (clock) await act(() => vi.advanceTimersByTimeAsync(80));
    else await settle();
};

describe('MAP-450: the way you came through lights up', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('lights the nearest way back on the new floor, not the far one, then clears (MAP-451)', async () => {
        serve(WITH_WAY_BACK);
        const r = await open();
        expect(litAt(r)).toEqual([]);
        vi.useFakeTimers();
        await tapTag(r, '.map-floor-exit', true);
        expect(shown(r)).toBe('Floor 2');
        expect(anchors(r).map(t => t.style.left)).toEqual(['70%', '20%']);
        expect(litAt(r)).toEqual(['70%']);
        act(() => {
            vi.advanceTimersByTime(LIT_END_MS - 100);
        });
        expect(litAt(r)).toEqual(['70%']);
        act(() => {
            vi.advanceTimersByTime(20);
        });
        expect(litAt(r)).toEqual([]);
    });

    it('MAP-451: a second tap lights its own end and the moment runs again from it', async () => {
        serve(WITH_WAY_BACK);
        const r = await open();
        vi.useFakeTimers();
        await tapTag(r, '.map-floor-exit', true);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        await tapTag(r, '.map-floor-anchor.is-lit', true);
        expect(shown(r)).toBe('Floor 1');
        expect(litAt(r)).toEqual(['90%']);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(litAt(r)).toEqual(['90%']);
        act(() => {
            vi.advanceTimersByTime(600);
        });
        expect(litAt(r)).toEqual([]);
    });

    it('MAP-451: the light does not come back when the floor is shown again within the moment', async () => {
        serve(WITH_WAY_BACK);
        const r = await open();
        vi.useFakeTimers();
        await tapTag(r, '.map-floor-exit', true);
        expect(litAt(r)).toEqual(['70%']);
        await press(r, 'Floor 1', true);
        expect(litAt(r)).toEqual([]);
        await press(r, 'Floor 2', true);
        expect(shown(r)).toBe('Floor 2');
        expect(litAt(r)).toEqual([]);
    });

    it('lights nothing for a way with no way back, and the way back of the other fixture lights', async () => {
        serve(NO_WAY_BACK);
        const r = await open();
        await tapTag(r);
        expect(shown(r)).toBe('Floor 2');
        expect(anchors(r)).toEqual([]);
        expect(litAt(r)).toEqual([]);
    });

    it('lights nothing after a floor button, but a tap on the same map lights', async () => {
        serve(WITH_WAY_BACK);
        const r = await open();
        await press(r, 'Floor 2');
        expect(shown(r)).toBe('Floor 2');
        expect(anchors(r)).toHaveLength(2);
        expect(litAt(r)).toEqual([]);
        await press(r, 'Floor 1');
        await tapTag(r);
        expect(shown(r)).toBe('Floor 2');
        expect(litAt(r)).toEqual(['70%']);
    });

    it('lights the one merged tag that stands for the way back', async () => {
        serve(MERGED);
        const r = await open();
        await tapTag(r);
        expect(shown(r)).toBe('Floor 2');
        expect(anchors(r)).toHaveLength(1);
        expect(litAt(r)).toHaveLength(1);
    });

    it("MAP-450: a tap on the route's tag lights its far end too", async () => {
        serve(WITH_WAY_BACK);
        const goal = {
            label: 'Goal',
            world: [50, 10, 50] as [number, number, number],
            layerId: 'f2',
        };
        const at: Position3D = { x: 50, y: 0, z: 50, headingDeg: 0 };
        const r = render(
            <MapPanel
                {...mapPanelProps({
                    mapConfig: twoFloors(),
                    localNavs: new Set(['f1', 'f2']),
                    positionRef: { current: at },
                    yCoord: 0,
                    activeTrail: { trail: { label: 'Go', waypoints: [goal] }, seq: 1 },
                })}
            />,
        );
        await settle();
        await settle();
        expect(shown(r)).toBe('Floor 2');
        await tapTag(r, '.map-floor-tag');
        expect(shown(r)).toBe('Floor 1');
        expect(litAt(r)).toEqual(['90%']);
    });

    it('MAP-450: a way back in a room the level holds back is not among the tags and lights nothing', async () => {
        serve(HELD_NEAREST);
        const held = await open({ level: 'found', secret: true });
        await tapTag(held);
        expect(shown(held)).toBe('Floor 2');
        expect(anchors(held)).toEqual([]);
        expect(litAt(held)).toEqual([]);
    });

    it('MAP-450: with the nearest way back held back, a farther way back to the same floor lights', async () => {
        serve(HELD_WITH_FARTHER);
        const r = await open({ level: 'found', secret: true });
        await tapTag(r);
        expect(anchors(r).map(t => t.style.left)).toEqual(['20%']);
        expect(litAt(r)).toEqual(['20%']);
    });
});

describe('MAP-450: two ways at one spot to different floors', () => {
    it('lights only the one that leads to the floor just left', () => {
        const [first] = twoFloors().layers;
        if (!first) throw new Error('no layer');
        const layers = [
            first,
            { ...first, id: 'f2', name: 'Floor 2' },
            { ...first, id: 'f3', name: 'Floor 3' },
        ];
        const view = {
            layer: first,
            vbW: 100,
            vbH: 100,
            angles: { yawDeg: 0, pitchDeg: 90 },
            pivotY: 0,
        };
        const exit = (to: string) => ({
            from: 'f2',
            at: [40, 0, 50] as [number, number, number],
            to,
            arrive: [40, 0, 50] as [number, number, number],
            direction: 'down' as const,
            needs: null,
        });
        const r = render(
            <FloorExitTags
                exits={[exit('f1'), exit('f3')]}
                layers={layers}
                view={view}
                onShowFloor={() => undefined}
                lit={{ at: [40, 0, 50], to: 'f3' }}
            />,
        );
        const tags = [...r.container.querySelectorAll('.map-floor-anchor')];
        expect(tags.map(t => t.classList.contains('is-lit'))).toEqual([false, true]);
    });
});
