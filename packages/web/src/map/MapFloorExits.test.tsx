import { act } from 'react';
import type { LocationMapConfig, NavGraph, NavLink, Position3D } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { FloorExitTags } from './MapFloorTags.js';
import { MapOptionsPopover } from './MapOptions.js';
import type { MapPanelProps } from './map-types.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import type { FloorExit } from '../nav/floorExits.js';

/*
 * MAP-312 to MAP-316: the Map marks each way to another floor without a route. Two floors over one
 * 100-square room; Floor 1's stairs at x=90 climb to Floor 2, and Floor 2 has a door back at x=70
 * and a row of holes to Floor 1.
 */

const named = (n: number) => `Floor ${n}`;
function twoFloors(): LocationMapConfig {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return {
        ...map,
        hysteresisMs: 0,
        layers: [
            { ...layer, id: 'f1', name: named(1), yRange: [-5, 5] },
            { ...layer, id: 'f2', name: named(2), yRange: [5, 15] },
        ],
    };
}
const square = (floor: number) => ({ floor, loops: [[0, 0, 100, 0, 100, 100, 0, 100]] });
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
    areas: [square(floor)],
    links,
});
const GRAPHS: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [
        link(70, 'f1'),
        link(20, 'f1', { kind: 'drop' }),
        link(22, 'f1', { kind: 'drop' }),
    ]),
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

async function openOn(y: number, over: Partial<MapPanelProps> = {}) {
    const at: Position3D = { x: 50, y, z: 50, headingDeg: 0 };
    const props = mapPanelProps({
        mapConfig: twoFloors(),
        localNavs: new Set(['f1', 'f2']),
        positionRef: { current: at },
        yCoord: y,
        ...over,
    });
    const r = render(<MapPanel {...props} />);
    await settle();
    return r;
}
type Rendered = ReturnType<typeof render>;
const exitTags = (r: Rendered) =>
    [...r.container.querySelectorAll('.map-floor-exit')].map(t => t.getAttribute('aria-label'));
const shownFloor = (r: Rendered) => r.container.querySelector('.fl-btn.active')?.textContent;

describe('MapPanel marks the ways to other floors', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-312: with no route, Floor 1 marks its stairs up', async () => {
        serve(GRAPHS);
        const r = await openOn(0);
        expect(shownFloor(r)).toBe('Floor 1');
        expect(exitTags(r)).toEqual(['Up to Floor 2']);
    });

    it('MAP-313: Floor 2 marks its door down and its two holes as one drop, Floor 1 none of them', async () => {
        serve(GRAPHS);
        const r = await openOn(10);
        expect(exitTags(r)).toEqual(['Down to Floor 1', 'Drop to Floor 1']);
    });

    it('MAP-316: with the switch off, no way is marked', async () => {
        serve(GRAPHS);
        const base = mapPanelProps().mapOptions;
        const r = await openOn(0, { mapOptions: { ...base, showFloorExits: false } });
        expect(exitTags(r)).toEqual([]);
    });

    it('MAP-312: a place whose walk data is not loaded marks nothing', async () => {
        serve({});
        const r = await openOn(0);
        expect(exitTags(r)).toEqual([]);
    });

    it('MAP-315: tapping the tag shows the floor it names', async () => {
        serve(GRAPHS);
        const r = await openOn(0);
        const tag = r.container.querySelector<HTMLElement>('.map-floor-exit');
        act(() => tag?.click());
        await settle();
        expect(shownFloor(r)).toBe('Floor 2');
    });
});

describe('FloorExitTags', () => {
    const exit: FloorExit = {
        from: 'f1',
        at: [90, 0, 50],
        to: 'f2',
        arrive: [70, 10, 50],
        direction: 'up',
        needs: 'a small key',
    };
    const layers = twoFloors().layers;
    const [first] = layers;

    it('MAP-312, MAP-315: says where it goes and what it needs, and taps through to where it comes out', () => {
        if (!first) throw new Error('no layer');
        const shown = vi.fn();
        const r = render(
            <FloorExitTags
                exits={[exit]}
                layers={layers}
                view={{
                    layer: first,
                    vbW: 100,
                    vbH: 100,
                    angles: { yawDeg: 0, pitchDeg: 90 },
                    pivotY: 0,
                }}
                onShowFloor={shown}
            />,
        );
        const tag = r.container.querySelector<HTMLElement>('.map-floor-exit');
        expect(tag?.textContent).toBe('↑To Floor 2 · needs a small key');
        expect(tag?.getAttribute('aria-label')).toBe('Up to Floor 2 · needs a small key');
        act(() => tag?.click());
        expect(shown).toHaveBeenCalledWith({ floor: 'f2', focus: [70, 10, 50] });
    });
});

describe('Map Options', () => {
    const popover = (over: { hasFloorExits: boolean; on?: boolean }) => {
        const change = vi.fn();
        const base = mapPanelProps().mapOptions;
        const r = render(
            <MapOptionsPopover
                options={{ ...base, ...(over.on === false ? { showFloorExits: false } : {}) }}
                onChange={change}
                modes={[]}
                hasPlaceNames={false}
                hasFloorExits={over.hasFloorExits}
                markedPinCount={0}
                onResetMarkedPins={() => {}}
                onClose={() => {}}
                categories={[]}
                onToggleCategory={() => {}}
                cellLists={[]}
                onToggleCellList={() => {}}
            />,
        );
        const row = [...r.container.querySelectorAll('.opt-row-btn')].find(
            b => b.textContent === 'Ways to other floors',
        );
        return { row, change };
    };

    it('MAP-316: offers the switch on by default, only where the place has more than one floor', () => {
        const { row } = popover({ hasFloorExits: true });
        expect(row?.querySelector('.chk.on')).not.toBeNull();
        expect(popover({ hasFloorExits: false }).row).toBeUndefined();
    });

    it('MAP-316: turning it off saves showFloorExits false', () => {
        const { row, change } = popover({ hasFloorExits: true });
        act(() => (row as HTMLElement).click());
        expect(change).toHaveBeenCalledWith(expect.objectContaining({ showFloorExits: false }));
    });
});
