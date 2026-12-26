import { act } from 'react';
import type { LocationMapConfig, NavGraph, NavLink, Position3D } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIT_END_MS } from '../hooks/useFloorTags.js';
import { MapPanel } from './MapPanel.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';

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
    f2: graph(10, [link(70, 'f1'), link(20, 'f1', { kind: 'drop' })]),
};
const NO_WAY_BACK: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(20, 'f1', { kind: 'drop' })].slice(0, 0)),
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

async function open() {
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
type Rendered = Awaited<ReturnType<typeof open>>;
const litTags = (r: Rendered) =>
    [...r.container.querySelectorAll('.map-floor-anchor.is-lit')].map(t =>
        t.getAttribute('aria-label'),
    );
const tapTag = async (r: Rendered, clock = false) => {
    act(() => r.container.querySelector<HTMLElement>('.map-floor-exit')?.click());
    if (clock) await act(() => vi.advanceTimersByTimeAsync(80));
    else await settle();
};

describe('MAP-450: the way you came through lights up', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('lights the nearest way back on the new floor, and no other, then clears (MAP-451)', async () => {
        serve(WITH_WAY_BACK);
        const r = await open();
        expect(litTags(r)).toEqual([]);
        vi.useFakeTimers();
        await tapTag(r, true);
        expect(r.container.querySelector('.fl-btn.active')?.textContent).toBe('Floor 2');
        expect(litTags(r)).toEqual(['Down to Floor 1']);
        act(() => {
            vi.advanceTimersByTime(LIT_END_MS - 100);
        });
        expect(litTags(r)).toEqual(['Down to Floor 1']);
        act(() => {
            vi.advanceTimersByTime(20);
        });
        expect(litTags(r)).toEqual([]);
    });

    it('lights nothing for a way with no way back', async () => {
        serve(NO_WAY_BACK);
        const r = await open();
        await tapTag(r);
        expect(r.container.querySelector('.fl-btn.active')?.textContent).toBe('Floor 2');
        expect(litTags(r)).toEqual([]);
    });

    it('lights nothing after a floor button', async () => {
        serve(WITH_WAY_BACK);
        const r = await open();
        const button = [...r.container.querySelectorAll<HTMLElement>('.fl-btn')]
            .filter(b => b.textContent === 'Floor 2')
            .pop();
        act(() => button?.click());
        await settle();
        expect(r.container.querySelector('.fl-btn.active')?.textContent).toBe('Floor 2');
        expect(litTags(r)).toEqual([]);
    });
});
