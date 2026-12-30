import { act } from 'react';
import type { LocationMapConfig, MapLayer, NavGraph, NavLink } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { FloorChangeTags, FloorExitTags } from './MapFloorTags.js';
import type { FloorExit } from '../nav/floorExits.js';
import type { MapPanelProps } from './map-types.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';

/*
 * MAP-317 (#788): a place the player visits from another (ITEMS-76) has one tab, so its floors
 * have no buttons; its floor tags say "Lower floor" / "Upper floor", never a floor's button name
 * (the player's own place may have a floor of that very name). Two floors, named as in the
 * Lost Woods seen from the Water Temple.
 */

const LOWER = 'B1/1F';
const UPPER = '2F';
function twoFloors(): LocationMapConfig {
    const map = oneLayerMap([]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    return {
        ...map,
        hysteresisMs: 0,
        layers: [
            { ...layer, id: 'f1', name: LOWER, yRange: [-5, 5] },
            { ...layer, id: 'f2', name: UPPER, yRange: [5, 15] },
        ],
    };
}
const square = (floor: number) => ({
    floor: floor * 10,
    loops: [[0, 0, 100, 0, 100, 100, 0, 100]],
});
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
    areas: [square(floor)],
    links,
});
const GRAPHS: Record<string, NavGraph> = {
    f1: graph(0, [link(90, 'f2')]),
    f2: graph(10, [link(70, 'f1')]),
};
function serve() {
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
}
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 80)));

/* the place is visited: its floor `layerId` is the one shown, and no player is in it */
async function visit(layerId: string, over: Partial<MapPanelProps> = {}) {
    const props = mapPanelProps({
        mapConfig: twoFloors(),
        localNavs: new Set(['f1', 'f2']),
        positionRef: { current: null },
        viewing: { hereName: 'Water Temple', onFollow: () => undefined, layerId },
        ...over,
    });
    const r = render(<MapPanel {...props} />);
    await settle();
    return r;
}
const tags = (r: ReturnType<typeof render>) => [
    ...r.container.querySelectorAll<HTMLElement>('.map-floor-exit'),
];
const wordsOf = (t: HTMLElement) => `${t.textContent}|${t.getAttribute('aria-label')}`;

describe('MAP-317: the floor tags of a place visited from another', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('name the way, not a floor button the place does not have', async () => {
        serve();
        const low = tags(await visit('f1'));
        expect(low).toHaveLength(1);
        expect(wordsOf(low[0]!)).toContain('Upper floor');
        const up = tags(await visit('f2'));
        expect(up).toHaveLength(1);
        expect(wordsOf(up[0]!)).toContain('Lower floor');
        for (const t of [...low, ...up]) {
            expect(wordsOf(t)).not.toContain(LOWER);
            expect(wordsOf(t)).not.toContain(UPPER);
        }
    });

    it('still show the other floor of the same place when tapped', async () => {
        serve();
        const r = await visit('f1');
        const before = r.container.querySelector('.map-stage')?.innerHTML;
        act(() => tags(r)[0]?.click());
        await settle();
        const after = tags(r).map(wordsOf).join();
        expect(after).toContain('Lower floor');
        expect(r.container.querySelector('.map-stage')?.innerHTML).not.toBe(before);
    });

    it("the player's own place keeps the floors' names", async () => {
        serve();
        const r = await visit('f1', { viewing: undefined });
        expect(wordsOf(tags(r)[0]!)).toContain(UPPER);
    });
});

/* three floors over one room: the first has ways up to both, far apart */
function threeFloors(yRange = true): LocationMapConfig {
    const base = twoFloors();
    const [l1, l2] = base.layers;
    if (!l1 || !l2) throw new Error('no layer');
    const drop = <T extends object>(l: T) => (yRange ? l : { ...l, yRange: undefined });
    return {
        ...base,
        layers: [
            drop({ ...l1, id: 'f1', name: 'Lobby' }),
            drop({ ...l1, id: 'f2', name: 'Cellar B1', yRange: [5, 15] }),
            drop({ ...l1, id: 'f3', name: 'Attic 3F', yRange: [15, 25] }),
        ],
    };
}
const THREE: Record<string, NavGraph> = {
    f1: graph(0, [link(20, 'f3'), link(80, 'f2')]),
    f2: graph(10, [link(50, 'f1')]),
    f3: graph(20, [link(50, 'f1')]),
};

describe('MAP-317: two ways to different floors the same way are told apart', () => {
    afterEach(() => vi.unstubAllGlobals());
    const serveThree = (g: Record<string, NavGraph>) => {
        Object.assign(GRAPHS, g);
        serve();
    };

    it('the nearer floor is "Upper floor", the next "2nd upper floor", each with its own label', async () => {
        serveThree(THREE);
        const r = await visit('f1', {
            mapConfig: threeFloors(),
            localNavs: new Set(['f1', 'f2', 'f3']),
        });
        const labels = tags(r).map(t => t.getAttribute('aria-label'));
        expect(labels).toHaveLength(2);
        expect(new Set(labels).size).toBe(2);
        /* the far way (to the higher floor) comes first in the walk data; the count is by height */
        const words = tags(r).map(t => t.textContent);
        expect(words).toEqual(['↑To 2nd upper floor', '↑To Upper floor']);
        expect(words.join()).not.toMatch(/Cellar|Attic|B1|3F/);
    });

    it('a floor with no height given still leads the way the stairs go', async () => {
        serveThree(THREE);
        const r = await visit('f1', {
            mapConfig: threeFloors(false),
            localNavs: new Set(['f1', 'f2', 'f3']),
        });
        const words = tags(r).map(wordsOf).join('|');
        expect(words).toContain('Upper floor');
        expect(words).not.toMatch(/Cellar|Attic|Lobby/);
    });
});

describe('MAP-317: the words of the other ways', () => {
    afterEach(() => vi.unstubAllGlobals());
    const view = (layer: MapLayer) => ({
        layer,
        vbW: 100,
        vbH: 100,
        angles: { yawDeg: 0, pitchDeg: 90 },
        pivotY: 0,
    });
    const layers = twoFloors().layers;
    const [first] = layers;
    const exit = (over: Partial<FloorExit>): FloorExit => ({
        from: 'f1',
        to: 'f2',
        at: [10, 0, 10],
        arrive: [10, 10, 10],
        direction: 'up',
        needs: null,
        ...over,
    });
    const labelsOf = (exits: FloorExit[], visiting = true) => {
        if (!first) throw new Error('no layer');
        const r = render(
            <FloorExitTags
                exits={exits}
                layers={layers}
                view={view(first)}
                onShowFloor={() => undefined}
                lit={null}
                visiting={visiting}
            />,
        );
        return [...r.container.querySelectorAll('.map-floor-exit')].map(t => ({
            text: t.textContent,
            spoken: t.getAttribute('aria-label'),
        }));
    };

    it('say the direction once in what is read out', () => {
        expect(labelsOf([exit({})])).toEqual([
            { text: '↑To Upper floor', spoken: 'Up to the upper floor' },
        ]);
        expect(labelsOf([exit({ direction: 'down', to: 'f2' })])[0]?.spoken).toBe(
            'Down to the lower floor',
        );
    });

    it('a drop is the lower floor, a level way the other floor', () => {
        expect(labelsOf([exit({ direction: 'drop' })])).toEqual([
            { text: '⤓To Lower floor', spoken: 'Drop to the lower floor' },
        ]);
        expect(labelsOf([exit({ direction: 'level' })])).toEqual([
            { text: 'To Other floor', spoken: 'To the other floor' },
        ]);
    });

    it('a locked way keeps its lock and says nothing of what it needs', () => {
        const [only] = labelsOf([exit({ needs: 'the small key' })]);
        expect(only?.spoken).toBe('Up to the upper floor');
        expect(JSON.stringify(only)).not.toMatch(/key|needs/);
    });

    it("several ways to one floor read alike; the player's own place names it", () => {
        const same = labelsOf([exit({}), exit({ at: [90, 0, 90] })]);
        expect(same.map(t => t.text)).toEqual(['↑To Upper floor', '↑To Upper floor']);
        expect(labelsOf([exit({})], false)[0]?.text).toBe('↑To ' + (layers[1]?.name ?? ''));
    });

    it("a route's own tags name no floor either on a visited place", () => {
        if (!first) throw new Error('no layer');
        const r = render(
            <FloorChangeTags
                changes={[
                    {
                        from: 'f1',
                        to: 'f2',
                        at: [1, 0, 1],
                        arrive: [1, 10, 1],
                        direction: 'up',
                        needs: null,
                    },
                    {
                        from: 'f2',
                        to: 'f1',
                        at: [2, 10, 2],
                        arrive: [2, 0, 2],
                        direction: 'down',
                        needs: null,
                    },
                ]}
                exits={[]}
                layer={first}
                layers={layers}
                view={view(first)}
                onShowFloor={() => undefined}
                lit={null}
                visiting
            />,
        );
        expect([...r.container.querySelectorAll('.map-floor-tag')].map(t => t.textContent)).toEqual(
            ['Up to Upper floor', 'From Upper floor'],
        );
        expect(r.container.textContent).not.toContain(LOWER);
        expect(r.container.textContent).not.toContain(UPPER);
    });
});
