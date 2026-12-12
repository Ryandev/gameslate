import { act } from 'react';
import type { MapTrail, NavGraph, NavLink } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';
import { render } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';

/* The map panel mounted in jsdom: what it does on arrival, before any interaction. */

const noop = () => {};

function twoFloors() {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return { ...map, layers: [layer, { ...layer, id: 'f2', name: 'f2' }] };
}

function props(over: Partial<MapPanelProps> = {}): MapPanelProps {
    return {
        registryBaseUrl: '/registry',
        gameId: 'game',
        locationId: 'temple',
        mapConfig: oneLayerMap([pin('target', { world: [80, 0, 80] })]),
        positionRef: { current: null },
        trailRef: { current: [] },
        gameState: state({ position: null }),
        manualDoneForGame: new Set(),
        pinRules: [],
        pinCategories: [],
        unitsPerMeter: 1,
        customPinsForLocation: [],
        onUpsertCustomPin: noop,
        onDeleteCustomPin: noop,
        onTogglePinDone: noop,
        onResetManualPins: noop,
        activeObjectiveIds: new Set(),
        objectives: {},
        mapOptions: {
            showUncollected: true,
            showSecrets: true,
            showEntryExits: true,
            showWalkedTrail: false,
            groupPinsBelowZoom: 2,
        },
        onChangeMapOptions: noop,
        optionsOpen: false,
        onToggleOptions: noop,
        place: { title: 'Street', lastPlayed: false },
        onDismissNudgeCard: noop,
        onUpgradeNudge: noop,
        onClearOverlay: noop,
        onRequestNudge: noop,
        onPlotRouteToLandmark: noop,
        onPlotRouteThrough: noop,
        onTriggerWayfind: noop,
        onContinueNudgeInChat: noop,
        getSpotHint: () => null,
        onAskAiAboutSpot: () => Promise.resolve(null),
        ...over,
    };
}

describe('MapPanel on arrival', () => {
    beforeEach(() => {
        /* the floorplan SVG isn't needed here; a failed fetch leaves the raw map */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('MAP-01: names the place under its floor buttons (the maintainer, 2026-12-09)', () => {
        const r = render(
            <MapPanel
                {...props({ mapConfig: twoFloors(), place: { title: 'Street', lastPlayed: true } })}
            />,
        );
        expect(
            r.container.querySelector('.map-floors-and-place ~ .map-place-row .map-place-caption')
                ?.textContent,
        ).toBe('Last played · Street');
    });

    it('MAP-09: with no floor buttons, names the place in their corner, not a row below', () => {
        const r = render(
            <MapPanel {...props({ place: { title: 'Street', lastPlayed: false } })} />,
        );
        expect(r.container.querySelectorAll('.fl-btn')).toHaveLength(0);
        expect(
            r.container.querySelector('.map-floors-and-place > .map-place-caption')?.textContent,
        ).toBe('Street');
        expect(r.container.querySelector('.map-place-row')).toBeNull();
    });

    it('MAP-06: shows floor buttons only when there is more than one floor', () => {
        const one = render(<MapPanel {...props()} />);
        expect(one.container.querySelectorAll('.fl-btn')).toHaveLength(0);
        const r = render(<MapPanel {...props({ mapConfig: twoFloors() })} />);
        expect([...r.container.querySelectorAll('.fl-btn')].map(b => b.textContent)).toEqual([
            'f1',
            'f2',
        ]);
    });

    /* Regression (MapPanel split, #11): the new-place reset ran after the spotlight focus and
     * zoomed straight back out, so "On Map" opened the whole map instead of the objective. */
    it('opens zoomed in on a spotlight that was set before it mounted', async () => {
        const r = render(
            <MapPanel
                {...props({ spotlight: { target: { landmarkId: 'target', label: 'T' }, seq: 1 } })}
            />,
        );
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).toMatch(/\bis-zoomed\b/);
    });

    it('opens on the whole map without one', async () => {
        const r = render(<MapPanel {...props()} />);
        await act(async () => {});
        expect(r.container.querySelector('.map-stage')?.className).not.toMatch(/\bis-zoomed\b/);
    });
});

/*
 * Two floors over one 100-square place, each a west and an east room joined at x=50. Stairs in
 * the east room climb from x=90 on floor 1 to x=70 on floor 2, and come back down.
 */
const room = (x0: number, floor: number) => ({
    floor,
    loops: [[x0, 0, x0 + 50, 0, x0 + 50, 100, x0, 100]],
});
const walk = (from: number, to: number): NavLink => ({
    from,
    to,
    a: [50, 0],
    b: [50, 100],
    kind: 'walk',
});
const floorGraph = (y: number, stairs: NavLink): NavGraph => ({
    schemaVersion: 1,
    areas: [room(0, y), room(50, y)],
    links: [walk(0, 1), walk(1, 0), stairs],
});
const GRAPHS: Record<string, NavGraph> = {
    f1: floorGraph(0, { ...walk(1, 1), a: [90, 40], b: [90, 60], toLayer: 'f2', dest: [70, 50] }),
    f2: floorGraph(10, { ...walk(1, 1), a: [70, 40], b: [70, 60], toLayer: 'f1', dest: [90, 50] }),
};

function serveGraphs(graphs: Record<string, unknown>) {
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
            const id = /navs\/([^./]+)\.json/.exec(url)?.[1];
            const graph = id ? graphs[id] : undefined;
            return Promise.resolve(
                graph ? Response.json(graph) : new Response('', { status: 404 }),
            );
        }),
    );
}

/* Long enough for the graphs' fetches to settle and the animation loop to plan a few frames. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 80)));

/* The player on floor 1's west side, then (once the graphs are in) routed to a spot on floor 2's
 * west side. */
async function routeUpstairs() {
    const at = props({
        mapConfig: twoFloors(),
        localNavs: new Set(['f1', 'f2']),
        positionRef: { current: { x: 20, y: 0, z: 50, headingDeg: 0 } },
    });
    const r = render(<MapPanel {...at} />);
    await settle();
    const trail: MapTrail = { label: 'Boss', waypoints: [{ world: [20, 10, 50], layerId: 'f2' }] };
    r.rerender(<MapPanel {...at} activeTrail={{ trail, seq: 1 }} />);
    await settle();
    return r;
}

const floorTags = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.map-floor-tag')].map(t => t.textContent);
const shownFloor = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.fl-btn.active')?.textContent;

describe('MapPanel routing across floors', () => {
    afterEach(() => vi.unstubAllGlobals());

    it("MAP-13: keeps the player's floor, draws only its stretch, and tags the stairs up", async () => {
        serveGraphs(GRAPHS);
        const r = await routeUpstairs();
        expect(shownFloor(r)).toBe('f1');
        expect(floorTags(r)).toEqual(['Up to f2']);
        /* the route on floor 1 runs from the player east to the stairs, never west to the goal */
        const d = r.container.querySelector('path.map-route-line');
        const xs = [...(d?.getAttribute('d') ?? '').matchAll(/[ML] ([\d.]+),/g)].map(m =>
            Number(m[1]),
        );
        expect(xs.length).toBeGreaterThan(1);
        expect(Math.max(...xs)).toBeCloseTo(90, 0);
        expect(xs.at(-1)).toBeCloseTo(90, 0);
    });

    it('MAP-13: tapping the tag shows the floor it names, tagged where the route arrives', async () => {
        serveGraphs(GRAPHS);
        const r = await routeUpstairs();
        r.click(r.button('Up to f2'));
        await settle();
        expect(shownFloor(r)).toBe('f2');
        expect(floorTags(r)).toEqual(['From f1']);
    });

    it('MAP-14: says walking routes are off, naming the floor, when a graph leads nowhere', async () => {
        serveGraphs({ ...GRAPHS, f2: floorGraph(10, { ...walk(1, 1), toLayer: 'cellar' }) });
        const r = await routeUpstairs();
        const problem = r.container.querySelector('.map-nav-problem')?.textContent ?? '';
        expect(problem).toMatch(/^Walking routes are off on this map/);
        expect(problem).toContain('floor "f2" link 2 leads to floor "cellar"');
        expect(problem).toContain('Rebuild the maps in the cog (⚙)');
        expect(floorTags(r)).toEqual([]);
    });
});
