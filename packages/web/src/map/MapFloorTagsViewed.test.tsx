import { act } from 'react';
import type { LocationMapConfig, NavGraph, NavLink } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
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
