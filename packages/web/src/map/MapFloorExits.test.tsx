import { act } from 'react';
import type {
    LocationMapConfig,
    NavGraph,
    NavLink,
    Position3D,
    SpoilerLevel,
} from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ViewModule from '../hooks/useMapView.js';
import { MapPanel } from './MapPanel.js';
import { FloorExitTags } from './MapFloorTags.js';
import { MapOptionsPopover } from './MapOptions.js';
import type { MapPanelProps } from './map-types.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import type { FloorExit } from '../nav/floorExits.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* the camera's centring is seen where the tap asks for it: every call still runs */
const centred = vi.hoisted(() => vi.fn());
vi.mock('../hooks/useMapView.js', async importOriginal => {
    const real = await importOriginal<typeof ViewModule>();
    return {
        ...real,
        useMapView: (...args: Parameters<typeof real.useMapView>) => {
            const v = real.useMapView(...args);
            return {
                ...v,
                centerCameraOnWorld: (...a: Parameters<typeof v.centerCameraOnWorld>) => {
                    centred(...a);
                    v.centerCameraOnWorld(...a);
                },
            };
        },
    };
});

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
/* a storey is 100 units: a step under 25 is a door sill (MAP-383) */
const square = (floor: number) => ({
    floor: floor * 10,
    loops: [[0, 0, 100, 0, 100, 100, 0, 100]],
});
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

    it('MAP-313: the landing floor marks its door down and its two holes as one drop, and no drop tag on the floor they land on', async () => {
        serve(GRAPHS);
        const r = await openOn(10);
        expect(shownFloor(r)).toBe('Floor 2');
        expect(exitTags(r)).toEqual(['Down to Floor 1', 'Drop to Floor 1']);
        const lower = await openOn(0);
        expect(shownFloor(lower)).toBe('Floor 1');
        expect(exitTags(lower).filter(t => t?.startsWith('Drop'))).toEqual([]);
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

describe('MAP-643: a way whose pin is drawn has no tag of its own', () => {
    afterEach(() => vi.unstubAllGlobals());
    const withPin = (over: Record<string, unknown>): LocationMapConfig => {
        const map = twoFloors();
        const [first, ...rest] = map.layers;
        if (!first) throw new Error('no layer');
        const exitPin = pin('stairs', {
            kind: 'exit',
            label: 'To Floor 2',
            world: [90, 0, 50],
            opensFloor: 'f2',
            ...over,
        } as never);
        return { ...map, layers: [{ ...first, landmarks: [exitPin] }, ...rest] };
    };
    const celled = { ...GRAPHS, f1: graph(0, [link(90, 'f2', { cell: 'a1' })]) };

    it('leaves the link without a tag when the pin names the same floor and cell', async () => {
        serve(celled);
        const r = await openOn(0, { mapConfig: withPin({ cell: 'a1' }) });
        expect(exitTags(r)).toEqual([]);
    });

    it('keeps the tag where the pin names no cell, or another', async () => {
        serve(celled);
        expect(exitTags(await openOn(0, { mapConfig: withPin({}) }))).toEqual(['Up to Floor 2']);
        expect(exitTags(await openOn(0, { mapConfig: withPin({ cell: 'b2' }) }))).toEqual([
            'Up to Floor 2',
        ]);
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

    it('MAP-352: a locked way reads only "To <floor>" with its lock: no reason in its words, name or title, and one tap goes', () => {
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
                lit={null}
            />,
        );
        const tag = r.container.querySelector<HTMLElement>('.map-floor-exit');
        expect(tag?.textContent).toBe('↑To Floor 2');
        expect(tag?.querySelector('.map-floor-exit-lock')).not.toBeNull();
        expect(tag?.getAttribute('aria-label')).toBe('Up to Floor 2');
        expect(tag?.hasAttribute('title')).toBe(false);
        expect(r.container.innerHTML).not.toMatch(/needs|small key/i);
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
        expect(row?.querySelector('.switch.on')).not.toBeNull();
        expect(popover({ hasFloorExits: false }).row).toBeUndefined();
    });

    it('MAP-316: turning it off saves showFloorExits false', () => {
        const { row, change } = popover({ hasFloorExits: true });
        act(() => (row as HTMLElement).click());
        expect(change).toHaveBeenCalledWith(expect.objectContaining({ showFloorExits: false }));
    });
});

/* three floors, the third withheld until a flag: Floor 1 has stairs to both */
function threeFloors(revealAll: boolean): LocationMapConfig {
    const base = twoFloors();
    const [first] = base.layers;
    if (!first) throw new Error('no layer');
    const wait = { flag: 'unlocked' };
    return {
        ...base,
        layers: [
            {
                ...first,
                id: 'f1',
                name: named(1),
                yRange: [-5, 5],
                ...(revealAll ? { revealWhen: wait } : {}),
            },
            {
                ...first,
                id: 'f2',
                name: named(2),
                yRange: [5, 15],
                ...(revealAll ? { revealWhen: wait } : {}),
            },
            { ...first, id: 'f3', name: named(3), yRange: [15, 25], revealWhen: wait },
        ],
    };
}
const WITHHOLDING: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2'), link(60, 'f3')]),
    f2: graph(10, []),
    f3: graph(20, []),
};

describe('MapPanel leaves a withheld floor out of the tags (SPOILERS-36, MAP-314)', () => {
    afterEach(() => vi.unstubAllGlobals());
    const open = async (mapConfig: LocationMapConfig, at: Position3D | null) => {
        const gameState = state({ position: null });
        const props = mapPanelProps({
            mapConfig,
            gameState,
            localNavs: new Set(['f1', 'f2', 'f3']),
            positionRef: { current: at },
            yCoord: at?.y ?? 0,
        });
        const r = render(
            underSpoilers(<MapPanel {...props} />, scopeAt('found', { state: gameState })),
        );
        await settle();
        return r;
    };

    it('MAP-314: a way to a floor the level withholds is not marked, the others are', async () => {
        serve(WITHHOLDING);
        const r = await open(threeFloors(false), { x: 50, y: 0, z: 50, headingDeg: 0 });
        expect(exitTags(r)).toEqual(['Up to Floor 2']);
    });

    it('MAP-314: with no position and every floor withheld, the guessed first floor marks none', async () => {
        serve(WITHHOLDING);
        const r = await open(threeFloors(true), null);
        expect(exitTags(r)).toEqual([]);
    });
});

describe('MapPanel tags centre the floor they show (MAP-315)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        centred.mockClear();
    });
    const tapped = (r: Rendered, selector: string) => {
        act(() => r.container.querySelector<HTMLElement>(selector)?.click());
        return settle();
    };

    it("MAP-315: a way's tag centres the other floor, not the shown one, at the zoom of a banner tap", async () => {
        serve(GRAPHS);
        const r = await openOn(0);
        await tapped(r, '.map-floor-exit');
        expect(centred).toHaveBeenCalledTimes(1);
        const [focus, zoom] = centred.mock.calls[0] ?? [];
        expect(focus.layer.id).toBe('f2');
        expect(focus.world).toEqual([90, expect.any(Number), 50]);
        expect(zoom).toBe(2.05);
    });

    it('MAP-315: floors that fade into each other keep the view: the tag centres nothing at once', async () => {
        serve(GRAPHS);
        const drawn = twoFloors();
        const framed = {
            ...drawn,
            layers: drawn.layers.map(l => ({
                ...l,
                affine: [1, 0, 0, 0, 1, 0] as typeof l.affine,
            })),
        };
        const r = await openOn(0, { mapConfig: framed });
        await tapped(r, '.map-floor-exit');
        expect(shownFloor(r)).toBe('Floor 2');
        expect(centred).not.toHaveBeenCalled();
    });

    it("MAP-315: a route's arrival tag centres the floor it came from, where the route left it", async () => {
        serve(GRAPHS);
        const goal = {
            label: 'Goal',
            world: [50, 10, 50] as [number, number, number],
            layerId: 'f2',
        };
        const r = await openOn(0, {
            activeTrail: { trail: { label: 'Go', waypoints: [goal] }, seq: 1 },
        });
        await settle(); /* the walk data lands, then the next frame plans the route */
        /* the route's arrival shows the floor it ends on, tagged where it came from */
        expect(shownFloor(r)).toBe('Floor 2');
        expect(r.container.querySelector('.map-floor-tag')?.textContent).toBe('From Floor 1');
        centred.mockClear();
        await tapped(r, '.map-floor-tag');
        const [focus, zoom] = centred.mock.calls[0] ?? [];
        expect(focus.layer.id).toBe('f1');
        expect(focus.world[0]).toBeCloseTo(90, 0);
        expect(zoom).toBe(2.05);
    });
});

describe('MapPanel holds back a way into a room not drawn (MAP-350)', () => {
    afterEach(() => vi.unstubAllGlobals());
    /* Floor 1 has a room the level draws only once explored; its stairs name no cell */
    const withRooms = (rooms: boolean): LocationMapConfig => {
        const base = twoFloors();
        const [first, second] = base.layers;
        if (!first || !second) throw new Error('no layers');
        const hidden = rooms ? { exploredWhen: { hall: { flag: 'seen' } } } : {};
        return { ...base, layers: [{ ...first, ...hidden }, second] };
    };
    const open = async (level: SpoilerLevel, rooms: boolean) => {
        serve(GRAPHS);
        const gameState = state({ position: null });
        const props = mapPanelProps({
            mapConfig: withRooms(rooms),
            gameState,
            localNavs: new Set(['f1', 'f2']),
            positionRef: { current: { x: 50, y: 0, z: 50, headingDeg: 0 } },
            yCoord: 0,
        });
        const r = render(
            underSpoilers(<MapPanel {...props} />, scopeAt(level, { state: gameState })),
        );
        await settle();
        return exitTags(r);
    };

    it("MAP-350: at 'Only what I've found', a place with rooms held back marks no way whose cell is unknown", async () => {
        expect(await open('found', true)).toEqual([]);
    });

    it('MAP-350: at the other levels, or with no room held back, the way is marked as before', async () => {
        expect(await open('left', true)).toEqual(['Up to Floor 2']);
        expect(await open('all', true)).toEqual(['Up to Floor 2']);
        expect(await open('found', false)).toEqual(['Up to Floor 2']);
    });
});

/* Floor 1's stairs at x=90 are in the tower; its door at x=30 names no cell */
describe("MapPanel follows a way's own cell, and the floor as a whole where it names none (MAP-370)", () => {
    afterEach(() => vi.unstubAllGlobals());
    const CELLS: Record<string, NavGraph> = {
        f1: graph(0, [link(90, 'f2', { cell: 'tower' }), link(30, 'f2')]),
        f2: graph(10, []),
    };
    const open = async (explored: boolean, level: SpoilerLevel = 'found') => {
        serve(CELLS);
        const base = twoFloors();
        const [first, ...rest] = base.layers;
        if (!first) throw new Error('no layer');
        const gameState = state({ position: null, flags: { tower: explored } });
        const props = mapPanelProps({
            mapConfig: {
                ...base,
                layers: [{ ...first, exploredWhen: { tower: { flag: 'tower' } } }, ...rest],
            },
            gameState,
            localNavs: new Set(['f1', 'f2']),
            positionRef: { current: { x: 50, y: 0, z: 50, headingDeg: 0 } },
            yCoord: 0,
        });
        const r = render(
            underSpoilers(<MapPanel {...props} />, scopeAt(level, { state: gameState })),
        );
        await settle();
        return r;
    };

    it("MAP-370: the tower's stairs have no tag until the tower is explored, then they have one", async () => {
        expect(exitTags(await open(false))).toEqual([]);
        /* the door names no cell, so the floor's held-back rooms still hide it (MAP-350) */
        expect(exitTags(await open(true))).toEqual(['Up to Floor 2']);
    });

    it('MAP-370: at Everything both are drawn', async () => {
        expect(exitTags(await open(false, 'all'))).toEqual(['Up to Floor 2', 'Up to Floor 2']);
    });

    it("MAP-371: the route's own tag over a link in a room not entered is still drawn", async () => {
        serve({ f1: graph(0, [link(90, 'f2', { cell: 'tower' })]), f2: graph(10, []) });
        const base = twoFloors();
        const [first, ...rest] = base.layers;
        if (!first) throw new Error('no layer');
        const gameState = state({ position: null });
        const goal = {
            label: 'Goal',
            world: [50, 10, 50] as [number, number, number],
            layerId: 'f2',
        };
        const props = mapPanelProps({
            mapConfig: {
                ...base,
                layers: [{ ...first, exploredWhen: { tower: { flag: 'tower' } } }, ...rest],
            },
            gameState,
            localNavs: new Set(['f1', 'f2']),
            positionRef: { current: { x: 50, y: 0, z: 50, headingDeg: 0 } },
            yCoord: 0,
            activeTrail: { trail: { label: 'Go', waypoints: [goal] }, seq: 1 },
        });
        const r = render(
            underSpoilers(<MapPanel {...props} />, scopeAt('found', { state: gameState })),
        );
        await settle();
        await settle();
        expect(shownFloor(r)).toBe('Floor 2');
        expect(r.container.querySelector('.map-floor-tag')?.textContent).toBe('From Floor 1');
    });
});

describe("the arrow follows the floors' heights, not the order they are listed in (MAP-351)", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        centred.mockClear();
    });
    type Range = [number, number];
    /* the floors as a pack may list them: Floor 1's range and Floor 2's, in the order given */
    const listed = (
        low: Range,
        high: Range,
        order: 'low first' | 'high first',
    ): LocationMapConfig => {
        const [first] = twoFloors().layers;
        if (!first) throw new Error('no layer');
        const floors = [
            { ...first, id: 'f1', name: named(1), yRange: low },
            { ...first, id: 'f2', name: named(2), yRange: high },
        ];
        return { ...twoFloors(), layers: order === 'low first' ? floors : floors.reverse() };
    };
    const STACKED: [Range, Range] = [
        [-5, 5],
        [5, 15],
    ];
    /* Fire's kind: one floor's range inside the other's, so only the stair can say */
    const NESTED: [Range, Range] = [
        [-100, 100],
        [-20, 50],
    ];
    /* the stair's heights say down: the ranges must win */
    const LOWER = { f1: graph(0, [link(90, 'f2')]), f2: graph(-10, [link(70, 'f1')]) };
    const route = (r: Rendered) => r.container.querySelector('.map-floor-tag')?.textContent;

    it.each(['low first', 'high first'] as const)(
        'MAP-351: with the floors listed %s, the stairs up from the lower floor say up',
        async order => {
            serve(GRAPHS);
            const r = await openOn(0, { mapConfig: listed(...STACKED, order) });
            expect(exitTags(r)).toEqual(['Up to Floor 2']);
        },
    );

    it.each(['low first', 'high first'] as const)(
        'MAP-351: with the floors listed %s, the door down from the upper floor says down',
        async order => {
            serve(GRAPHS);
            const r = await openOn(10, { mapConfig: listed(...STACKED, order) });
            expect(exitTags(r)).toEqual(['Down to Floor 1', 'Drop to Floor 1']);
        },
    );

    it('MAP-351: the heights beat a stair that contradicts them', async () => {
        /* Floor 2 is above Floor 1 by range, though its walk data sits lower */
        serve({ f1: graph(0, [link(90, 'f2')]), f2: graph(-10, [link(70, 'f1')]) });
        const r = await openOn(0, { mapConfig: listed(...STACKED, 'high first') });
        expect(exitTags(r)).toEqual(['Up to Floor 2']);
    });

    it('MAP-351: a nested pair takes the stairs own direction, either way round', async () => {
        serve(GRAPHS);
        const up = await openOn(-80, { mapConfig: listed(...NESTED, 'low first') });
        expect(exitTags(up)).toEqual(['Up to Floor 2']);
        serve({ f1: graph(0, [link(90, 'f2')]), f2: graph(-10, []) });
        const down = await openOn(-80, { mapConfig: listed(...NESTED, 'high first') });
        expect(exitTags(down)).toEqual(['Down to Floor 2']);
    });

    it.each([
        ['stacked, high first', { mapConfig: listed(...STACKED, 'high first'), lower: true }],
        ['stacked, low first', { mapConfig: listed(...STACKED, 'low first'), lower: true }],
        ['nested', { mapConfig: listed(...NESTED, 'low first'), lower: false }],
    ])("MAP-351: a route's own tag says it too: %s", async (_, { mapConfig, lower }) => {
        const [y, words] = lower ? [-10, 'Up to Floor 2'] : [10, 'Up to Floor 2'];
        serve(lower ? LOWER : GRAPHS);
        const goal = {
            label: 'Goal',
            world: [50, y, 50] as [number, number, number],
            layerId: 'f2',
        };
        const r = await openOn(0, {
            mapConfig,
            activeTrail: { trail: { label: 'Go', waypoints: [goal] }, seq: 1 },
        });
        await settle();
        /* where the map opens depends on how the floors are listed: be on the floor it leaves */
        if (shownFloor(r) === 'Floor 2') {
            act(() => r.container.querySelector<HTMLElement>('.map-floor-tag')?.click());
            await settle();
        }
        expect(shownFloor(r)).toBe('Floor 1');
        expect(route(r)).toBe(words);
    });
});

describe('a row of holes is one tag by what overlaps on the screen (MAP-313)', () => {
    afterEach(() => vi.unstubAllGlobals());
    const holes = (xs: number[]): Record<string, NavGraph> => ({
        f1: graph(0, []),
        f2: graph(
            10,
            xs.map(x => link(x, 'f1', { kind: 'drop' })),
        ),
    });

    it('MAP-313: five holes whose tags overlap on the screen (the map is 3.6 px a unit here) are one drop tag', async () => {
        serve(holes([10, 16, 22, 28, 34]));
        const r = await openOn(10);
        expect(exitTags(r)).toEqual(['Drop to Floor 1']);
    });

    it('MAP-313: holes whose tags would not overlap stay two tags', async () => {
        serve(holes([5, 95]));
        const r = await openOn(10);
        expect(exitTags(r)).toEqual(['Drop to Floor 1', 'Drop to Floor 1']);
    });
});

describe('a way that needs nothing has no lock (MAP-352)', () => {
    it('MAP-352: no lock on an open way', () => {
        const layers = twoFloors().layers;
        const [first] = layers;
        if (!first) throw new Error('no layer');
        const free: FloorExit = {
            from: 'f1',
            at: [90, 0, 50],
            to: 'f2',
            arrive: [70, 10, 50],
            direction: 'up',
            needs: null,
        };
        const r = render(
            <FloorExitTags
                exits={[free]}
                layers={layers}
                view={{
                    layer: first,
                    vbW: 100,
                    vbH: 100,
                    angles: { yawDeg: 0, pitchDeg: 90 },
                    pivotY: 0,
                }}
                onShowFloor={vi.fn()}
                lit={null}
            />,
        );
        expect(r.container.querySelector('.map-floor-exit-lock')).toBeNull();
    });
});

describe('a tag is over a pin on its door and takes its own tap (MAP-353)', () => {
    afterEach(() => vi.unstubAllGlobals());
    const withPinOnDoor = (): LocationMapConfig => {
        const base = twoFloors();
        const [first, second] = base.layers;
        if (!first || !second) throw new Error('no layers');
        const door = pin('door', { world: [90, 0, 50] });
        return { ...base, layers: [{ ...first, landmarks: [...first.landmarks, door] }, second] };
    };

    it('MAP-353: the tag is drawn after the pins, so over them, and its label is what takes the tap', async () => {
        serve(GRAPHS);
        const r = await openOn(0, { mapConfig: withPinOnDoor() });
        const marker = r.container.querySelector('.map-landmark');
        const tag = r.container.querySelector<HTMLElement>('.map-floor-exit');
        expect(marker).not.toBeNull();
        expect(tag).not.toBeNull();
        expect(marker?.compareDocumentPosition(tag as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        act(() => tag?.querySelector<HTMLElement>('.map-floor-label')?.click());
        await settle();
        expect(shownFloor(r)).toBe('Floor 2');
    });
});
