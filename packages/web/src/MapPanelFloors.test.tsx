import { act } from 'react';
import type { LocationMapConfig, MapTrail, NavGraph, NavLink, Position3D } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './map/MapPanel.js';
import type { MapPanelProps } from './map/map-types.js';
import { oneLayerMap } from './testing/fixtures.js';
import { mapPanelProps } from './testing/mapPanelProps.js';
import { render } from './testing/render.js';
import { stubFloorWidths } from './testing/floorWidths.js';

/*
 * The map panel routing across floors in jsdom. Two floors over one 100-square place, named as
 * the floor buttons show them, each a west and an east room joined at x=50. Stairs in the east
 * room climb from x=90 on Floor 1 to x=70 on Floor 2, and come back down.
 */

/* `place`: the floors' names start with it, as "<place> - Floor 1" */
function namedFloors(place?: string): LocationMapConfig {
    const named = (n: number) => (place ? `${place} - Floor ${n}` : `Floor ${n}`);
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return {
        ...map,
        hysteresisMs: 0,
        layers: [
            { ...layer, id: 'f1', name: named(1), yRange: [-5, 5] },
            { ...layer, id: 'f2', name: named(2), yRange: [5, 55] },
        ],
    };
}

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
const floorGraph = (y: number, ...extra: NavLink[]): NavGraph => ({
    schemaVersion: 1,
    areas: [room(0, y), room(50, y)],
    links: [walk(0, 1), walk(1, 0), ...extra],
});
/* the upper floor stands 50 units up: a step under 25 is a door sill (MAP-383) */
const GRAPHS: Record<string, NavGraph> = {
    f1: floorGraph(0, { ...walk(1, 1), a: [90, 40], b: [90, 60], toLayer: 'f2', dest: [70, 50] }),
    f2: floorGraph(50, { ...walk(1, 1), a: [70, 40], b: [70, 60], toLayer: 'f1', dest: [90, 50] }),
};
/* graphs from before floors could be joined: each floor alone */
const UNJOINED: Record<string, NavGraph> = { f1: floorGraph(0), f2: floorGraph(50) };

/* by floor id: a graph (or any JSON), a response, 'offline', or nothing (404) */
type Serve = Record<string, unknown>;

function serve(graphs: Serve) {
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) => {
            const id = /navs\/([^./]+)\.json/.exec(url)?.[1];
            const what = id ? graphs[id] : undefined;
            if (what === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
            if (what instanceof Response) return Promise.resolve(what);
            return Promise.resolve(
                what === undefined ? new Response('', { status: 404 }) : Response.json(what),
            );
        }),
    );
}

/* Long enough for the graphs' fetches to settle and the animation loop to plan a few frames. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 80)));

const ON_FLOOR_1: Position3D = { x: 20, y: 0, z: 50, headingDeg: 0 };

/* The player on Floor 1's west side, then (once the graphs are in) routed to a spot on Floor 2's
 * west side; `named: false` leaves the floor out of the waypoint. */
async function routeUpstairs({
    named = true,
    place,
    fromAnotherScreen,
}: { named?: boolean; place?: string; fromAnotherScreen?: true } = {}) {
    const positionRef = { current: ON_FLOOR_1 };
    const base: MapPanelProps = mapPanelProps({
        mapConfig: namedFloors(place),
        ...(place ? { place: { title: place } } : {}),
        localNavs: new Set(['f1', 'f2']),
        positionRef,
        yCoord: 0,
    });
    const r = render(<MapPanel {...base} />);
    await settle();
    const waypoint = { world: [20, 50, 50] as [number, number, number] };
    const trail: MapTrail = {
        label: 'Boss',
        waypoints: [named ? { ...waypoint, layerId: 'f2' } : waypoint],
    };
    const withTrail = {
        ...base,
        activeTrail: { trail, seq: 1, ...(fromAnotherScreen ? { fromAnotherScreen } : {}) },
    };
    r.rerender(<MapPanel {...withTrail} />);
    await settle();
    /* the player walks to `at`, the game reporting their height as it does */
    const moveTo = async (at: Position3D) => {
        positionRef.current = at;
        r.rerender(<MapPanel {...withTrail} yCoord={at.y} />);
        await settle();
    };
    return { ...r, moveTo };
}

type Rendered = ReturnType<typeof render>;
const floorTags = (r: Rendered) =>
    [...r.container.querySelectorAll('.map-floor-tag')].map(t => t.textContent);
const shownFloor = (r: Rendered) => r.container.querySelector('.fl-btn.active')?.textContent;
const routeXs = (r: Rendered) => {
    const d = r.container.querySelector('path.map-route-line')?.getAttribute('d') ?? '';
    return [...d.matchAll(/[ML] ([\d.]+),/g)].map(m => Number(m[1]));
};
const routeCasing = (r: Rendered) => r.container.querySelector('path.map-route-casing');
const problem = (r: Rendered) => r.container.querySelector('.map-nav-problem');
const readout = (r: Rendered) => r.container.querySelector('.wayfind-dist-mono')?.textContent;

describe('MapPanel routing across floors', () => {
    afterEach(() => vi.unstubAllGlobals());

    it("MAP-13: keeps the player's floor, draws only its stretch, and tags the stairs up", async () => {
        serve(GRAPHS);
        const r = await routeUpstairs();
        expect(shownFloor(r)).toBe('Floor 1');
        expect(floorTags(r)).toEqual(['Up to Floor 2']);
        /* the route on Floor 1 runs from the player east to the stairs, never west to the goal */
        const xs = routeXs(r);
        expect(xs.length).toBeGreaterThan(1);
        expect(Math.max(...xs)).toBeCloseTo(90, 0);
        expect(xs.at(-1)).toBeCloseTo(90, 0);
    });

    it('MAP-49: the route line has a wider dark casing under it, on the same path', async () => {
        serve(GRAPHS);
        const r = await routeUpstairs();
        const line = r.container.querySelector('path.map-route-line');
        const casing = routeCasing(r);
        expect(line?.getAttribute('d')).toMatch(/^M /);
        expect(casing?.getAttribute('d')).toBe(line?.getAttribute('d'));
        expect(Number(casing?.getAttribute('stroke-width'))).toBeGreaterThan(
            Number(line?.getAttribute('stroke-width')),
        );
        expect(casing?.getAttribute('stroke')).toBe('rgba(12, 12, 36, 0.7)');
        /* under the dash: earlier in the same svg */
        expect(casing?.compareDocumentPosition(line as Node)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });

    it('MAP-13: tapping the tag shows the floor it names, tagged where the route arrives', async () => {
        serve(GRAPHS);
        const r = await routeUpstairs();
        r.click(r.button('Up to Floor 2'));
        await settle();
        expect(shownFloor(r)).toBe('Floor 2');
        expect(floorTags(r)).toEqual(['From Floor 1']);
    });

    /* Regression (review): the tags named the whole floor ("Up to Wine Cellar - Floor 2") while
     * its button, beside them, dropped the place (MAP-15) */
    it('MAP-13: the tags name floors as their buttons do', async () => {
        serve(GRAPHS);
        const r = await routeUpstairs({ place: 'Wine Cellar' });
        expect(floorTags(r)).toEqual(['Up to Floor 2']);
        r.click(r.button('Up to Floor 2'));
        await settle();
        expect(floorTags(r)).toEqual(['From Floor 1']);
    });

    /* Regression (review): after a tag tap the map stayed on the tapped floor for good, so it
     * stopped following the player once they had climbed and come back down. */
    it("MAP-13: follows the player's floor again once they reach the floor a tag showed", async () => {
        serve(GRAPHS);
        const r = await routeUpstairs();
        r.click(r.button('Up to Floor 2'));
        await settle();
        await r.moveTo({ x: 30, y: 50, z: 50, headingDeg: 0 });
        expect(shownFloor(r)).toBe('Floor 2');
        await r.moveTo(ON_FLOOR_1);
        expect(shownFloor(r)).toBe('Floor 1');
    });

    it('MAP-13: places a stop that names no floor on the floor whose walk data holds it, readout too', async () => {
        serve(GRAPHS);
        const r = await routeUpstairs({ named: false });
        expect(shownFloor(r)).toBe('Floor 1');
        expect(floorTags(r)).toEqual(['Up to Floor 2']);
        expect(readout(r)).toContain(' · Floor 2');
    });

    it('MAP-13: the readout names the floor as its button does', async () => {
        serve(GRAPHS);
        const r = await routeUpstairs({ named: false, place: 'Wine Cellar' });
        expect(readout(r)).toContain(' · Floor 2');
        expect(readout(r)).not.toContain('Wine Cellar');
    });

    /* Regression (review): any walk data kept the map on the player's floor, so with graphs that
     * don't join the floors a route to another floor drew straight on the wrong one. */
    it("shows the destination's floor, with the line, when the walk data doesn't join the floors", async () => {
        serve(UNJOINED);
        const r = await routeUpstairs();
        expect(shownFloor(r)).toBe('Floor 2');
        expect(routeXs(r).length).toBeGreaterThan(1);
        expect(floorTags(r)).toEqual([]);
    });

    it("MAP-602: a route another screen set shows its banner and leaves the player's floor shown, and the banner's tap goes to it", async () => {
        serve(UNJOINED);
        const r = await routeUpstairs({ fromAnotherScreen: true });
        expect(shownFloor(r)).toBe('Floor 1');
        expect(readout(r)).toContain(' · Floor 2');
        r.click(r.container.querySelector<HTMLElement>('.trail-tag-label') ?? undefined);
        await settle();
        expect(shownFloor(r)).toBe('Floor 2');
    });
});

describe('a Map opened by its own route (ITEMS-51, MAP-602)', () => {
    afterEach(() => vi.unstubAllGlobals());

    /* Regression: the Map opens guessing its first floor, then finds the player's. With the pin on
     * that first floor, only the PC's echo of the route, shown again, had put the right one up. */
    it("shows the pin's floor, also when that is the place's first and the player is on another", async () => {
        serve({});
        const r = render(
            <MapPanel
                {...mapPanelProps({
                    mapConfig: namedFloors(),
                    positionRef: { current: { x: 20, y: 50, z: 50, headingDeg: 0 } },
                    yCoord: 50,
                    activeTrail: {
                        trail: {
                            label: 'Boss',
                            waypoints: [{ world: [20, 0, 50], layerId: 'f1' }],
                        },
                        seq: 1,
                    },
                })}
            />,
        );
        await settle();
        expect(shownFloor(r)).toBe('Floor 1');
    });

    /* Regression: the guessed first floor was kept as if picked, for a route to a pin of another
     * place, whose stop names no floor here */
    it("a stop that names no floor leaves the player's floor shown, before the walk data is in and after", async () => {
        serve(GRAPHS);
        const r = render(
            <MapPanel
                {...mapPanelProps({
                    mapConfig: namedFloors(),
                    localNavs: new Set(['f1', 'f2']),
                    positionRef: { current: { x: 20, y: 50, z: 50, headingDeg: 0 } },
                    yCoord: 50,
                    activeTrail: {
                        trail: { label: 'Boss', waypoints: [{ world: [500, 0, 500] }] },
                        seq: 1,
                    },
                })}
            />,
        );
        expect(shownFloor(r)).toBe('Floor 2');
        await settle();
        expect(shownFloor(r)).toBe('Floor 2');
    });
});

describe('Follow over a floor the player is not on (MAP-601)', () => {
    afterEach(() => vi.unstubAllGlobals());

    const isFollowing = (r: Rendered) => r.button('Follow')?.classList.contains('active') === true;
    async function openMap() {
        serve({});
        const positionRef = { current: ON_FLOOR_1 };
        const base = mapPanelProps({ mapConfig: namedFloors(), positionRef, yCoord: 0 });
        const r = render(<MapPanel {...base} />);
        await settle();
        const tap = async (name: string) => {
            r.click(r.button(name));
            await settle();
        };
        return { r, tap };
    }

    it("shows the player's own floor and turns on, then off as before", async () => {
        const { r, tap } = await openMap();
        await tap('Floor 2');
        expect(shownFloor(r)).toBe('Floor 2');
        await tap('Follow');
        expect([shownFloor(r), isFollowing(r)]).toEqual(['Floor 1', true]);
        await tap('Follow');
        expect([shownFloor(r), isFollowing(r)]).toEqual(['Floor 1', false]);
    });

    it('lit already, it stays lit', async () => {
        const { r, tap } = await openMap();
        await tap('Follow');
        await tap('Floor 2');
        expect([shownFloor(r), isFollowing(r)]).toEqual(['Floor 2', true]);
        await tap('Follow');
        expect([shownFloor(r), isFollowing(r)]).toEqual(['Floor 1', true]);
    });
});

describe('MapPanel floor dropdown', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("MAP-16: choosing the player's own floor follows them again", async () => {
        serve({});
        stubFloorWidths({ rowPx: 900, roomPx: 200 });
        const positionRef = { current: ON_FLOOR_1 };
        const base = mapPanelProps({ mapConfig: namedFloors(), positionRef, yCoord: 0 });
        const r = render(<MapPanel {...base} />);
        await settle();
        const select = r.container.querySelector<HTMLSelectElement>('select.fl-select');
        if (!select) throw new Error('no floor dropdown');
        const choose = (id: string) =>
            act(() => {
                select.value = id;
                select.dispatchEvent(new Event('change', { bubbles: true }));
            });
        choose('f2');
        expect(select.value).toBe('f2');
        choose('f1');
        /* the player climbs: the map goes with them, as it does before any choice */
        positionRef.current = { x: 20, y: 50, z: 50, headingDeg: 0 };
        r.rerender(<MapPanel {...base} yCoord={50} />);
        await settle();
        expect(select.value).toBe('f2');
    });
});

describe("MapPanel when walk data can't be used", () => {
    afterEach(() => vi.unstubAllGlobals());

    const REBUILD = 'Rebuild the maps in the cog (⚙).';

    it.each([
        [
            "a link to a floor that isn't there",
            { f2: floorGraph(50, { ...walk(1, 1), toLayer: 'cellar' }) },
            "the walk data for Floor 2 leads to a floor that isn't there",
        ],
        [
            "a link to a room that isn't there",
            { f2: floorGraph(50, { ...walk(1, 7), toLayer: 'f1' }) },
            "the walk data for Floor 2 leads to a room that isn't there",
        ],
        ['a missing file (404)', { f2: undefined }, 'the walk data for Floor 2 is missing'],
        [
            'a file that fails the schema',
            { f2: { schemaVersion: 9 } },
            "the walk data for Floor 2 can't be read",
        ],
    ])(
        'MAP-14: %s turns routes off, naming the floor, and says to rebuild',
        async (_, over, detail) => {
            serve({ ...GRAPHS, ...over });
            const r = await routeUpstairs();
            expect(problem(r)?.textContent).toBe(
                `Walking routes are off on this map: ${detail}. ${REBUILD}`,
            );
            expect(r.button('Retry')).toBeUndefined();
            expect(floorTags(r)).toEqual([]);
        },
    );

    it('MAP-14: names the floor as its button does', async () => {
        serve({ ...GRAPHS, f2: undefined });
        const r = await routeUpstairs({ place: 'Wine Cellar' });
        expect(problem(r)?.textContent).toBe(
            `Walking routes are off on this map: the walk data for Floor 2 is missing. ${REBUILD}`,
        );
    });

    it.each([
        ['offline', 'offline'],
        ['answering 503', new Response('', { status: 503 })],
    ])(
        "MAP-14: a PC %s says the walk data couldn't be loaded, not to rebuild, and retries",
        async (_, f2) => {
            serve({ ...GRAPHS, f2 });
            const r = await routeUpstairs();
            expect(problem(r)?.textContent).toBe(
                "Walking routes are off on this map until the PC answers: the walk data for Floor 2 couldn't be loaded.Retry",
            );
            serve(GRAPHS);
            r.click(r.button('Retry'));
            await settle();
            await settle();
            expect(problem(r)).toBeNull();
            /* with no walk data when the route came, the map went to its floor, as it does then */
            expect(floorTags(r)).toEqual(['From Floor 1']);
        },
    );
});

describe('MapPanel when other asset code built the maps', () => {
    afterEach(() => vi.unstubAllGlobals());

    const OLDER =
        "This game's maps were built with Plugin A 0.5.11, not the installed 0.7.0: rebuild them in the cog (⚙) to update them.";
    const notices = (r: Rendered) =>
        [...r.container.querySelectorAll('.map-nav-problem')].filter(n => n.textContent === OLDER);

    it('MAP-17: says so once beside the tools, on every floor, and nothing when current', async () => {
        serve({});
        const base = mapPanelProps({ mapConfig: namedFloors(), mapsBuild: OLDER });
        const r = render(<MapPanel {...base} />);
        await settle();
        expect(notices(r)).toHaveLength(1);
        expect(notices(r)[0]?.closest('.map-bar-bottom')).not.toBeNull();
        r.click(r.button('Floor 2'));
        expect(shownFloor(r)).toBe('Floor 2');
        expect(notices(r)).toHaveLength(1);
        r.rerender(<MapPanel {...base} mapsBuild={null} />);
        expect(notices(r)).toHaveLength(0);
        expect(problem(r)).toBeNull();
    });
});
