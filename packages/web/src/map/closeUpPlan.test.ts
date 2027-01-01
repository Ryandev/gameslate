import type { CloseUp } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import {
    CLOSE_UP_BUDGET_BYTES,
    closeUpPlan,
    type CloseUpHeld,
    type CloseUpInput,
    type CloseUpPick,
} from './closeUpPlan.js';

/* a floor 1000 x 500 units; the screen shows 200 x 200 of it, middle at (400, 250); one css pixel
 * to a unit, so a room's box is as many device pixels as the device pixel ratio squares it */
const view = { x: 300, y: 150, width: 200, height: 200 };
const room = (
    x: number,
    y: number,
    sizes: readonly number[] = [100, 200],
    name = `r${x}-${y}`,
): CloseUp['cells'][string] => ({
    box: [x, y, 100, 100],
    images: sizes.map(s => ({ id: `${name}-${s}`, width: s, height: s })),
});
const cellsOf = (...entries: [string, CloseUp['cells'][string]][]): CloseUp['cells'] =>
    Object.fromEntries(entries);
const shown = () => 'shown' as const;

const planOf = (over: Partial<CloseUpInput> & { cells?: CloseUp['cells'] } = {}) => {
    const { cells, ...rest } = over;
    const cell = cells ?? cellsOf(['mid', room(350, 200, [100, 200], 'mid')]);
    const input: CloseUpInput = {
        floorKey: 'f1',
        closeUp: { from: 2, cells: cell },
        cellView: shown,
        zoom: 3,
        view,
        cssPixelsPerUnit: 1,
        devicePixelRatio: 1,
        zooming: false,
        mode: 'render',
        tilted: false,
        wasActive: false,
        held: [],
        built: new Set(Object.values(cell).flatMap(c => c.images.map(i => i.id))),
        failed: {},
        nowMs: 100_000,
        ...rest,
    };
    return closeUpPlan(input);
};
const held = (
    cell: string,
    imageId: string,
    state: CloseUpHeld['state'] = 'drawn',
): CloseUpHeld => ({
    floorKey: 'f1',
    cell,
    imageId,
    state,
});
const ids = (picks: CloseUpPick[]) => picks.map(p => p.imageId);

describe('MAP-606: when the close pictures are in use', () => {
    it('MAP-606: draws nothing under from and asks for the picture at from', () => {
        expect(planOf({ zoom: 1.99 })).toMatchObject({ active: false, load: [] });
        expect(planOf({ zoom: 2 })).toMatchObject({ active: true, load: [expect.anything()] });
    });

    it('MAP-606: once drawn it stays until the zoom is under 0.9 x from', () => {
        const mid = held('mid', 'mid-100');
        expect(planOf({ zoom: 1.8, wasActive: true, held: [mid] }).draw).toEqual([
            { cell: 'mid', imageId: 'mid-100' },
        ]);
        expect(planOf({ zoom: 1.79, wasActive: true, held: [mid] })).toMatchObject({
            active: false,
            draw: [],
        });
        /* never drawn before: the step back is not a way in */
        expect(planOf({ zoom: 1.9, wasActive: false }).active).toBe(false);
    });

    it('MAP-606: in the step back only what is held is kept: nothing new is asked for', () => {
        const cells = cellsOf(
            ['mid', room(350, 200, [100, 200], 'mid')],
            ['next', room(430, 200, [100, 200], 'next')],
        );
        const plan = planOf({
            cells,
            zoom: 1.85,
            wasActive: true,
            held: [held('mid', 'mid-100')],
        });
        expect(plan).toEqual({
            active: true,
            draw: [{ cell: 'mid', imageId: 'mid-100' }],
            load: [],
            drop: [],
        });
        /* at the line itself it asks again */
        expect(
            ids(planOf({ cells, zoom: 2, wasActive: true, held: [held('mid', 'mid-100')] }).load),
        ).toEqual(['next-100']);
    });

    it.each([
        ['Outline', { mode: 'outline' as const }],
        ['a tilted or turned map', { tilted: true }],
    ])('MAP-606: %s draws, loads and holds nothing', (_name, over) => {
        const plan = planOf({ ...over, wasActive: true, held: [held('mid', 'mid-100')] });
        expect(plan).toEqual({
            active: false,
            draw: [],
            load: [],
            drop: [{ cell: 'mid', imageId: 'mid-100' }],
        });
    });

    it('MAP-606: Hybrid draws as Render does', () => {
        expect(planOf({ mode: 'hybrid' }).load).toHaveLength(1);
    });
});

describe('MAP-607: a cell that is not shown is named nowhere', () => {
    it.each(['withheld', 'masked'] as const)('MAP-607: a %s cell is in no list', kind => {
        const plan = planOf({
            cells: cellsOf(
                ['mid', room(350, 200, [100, 200], 'mid')],
                ['secret', room(360, 210, [100, 200], 'sec')],
            ),
            cellView: cell => (cell === 'secret' ? kind : 'shown'),
        });
        expect(ids(plan.load)).toEqual(['mid-100']);
        const text = JSON.stringify(plan);
        expect(text).not.toContain('secret');
        expect(text).not.toContain('sec-');
    });

    it('MAP-607: a picture held for a cell that stopped being shown is dropped, not drawn', () => {
        const plan = planOf({
            cellView: () => 'withheld',
            held: [held('mid', 'mid-100')],
        });
        expect(plan.draw).toEqual([]);
        expect(plan.drop).toEqual([{ cell: 'mid', imageId: 'mid-100' }]);
    });
});

describe('MAP-608: only what is near the screen, nearest first, 4 at a time', () => {
    const cells = cellsOf(
        ['onscreen', room(350, 200)],
        ['margin', room(550, 200)] /* touches the half screen round it: x up to 600 */,
        ['far', room(700, 200)],
        ['edge', room(500, 200)] /* touches the screen's own edge */,
    );

    it('MAP-608: loads what touches the screen or half a screen round it, not the rest', () => {
        const plan = planOf({ cells });
        expect(plan.load.map(p => p.cell)).toEqual(['onscreen', 'edge', 'margin']);
    });

    it('MAP-608: starts with the nearest to the middle, and 13 cells start 4 at a time', () => {
        const thirteen = cellsOf(
            ...Array.from({ length: 13 }, (_, i): [string, CloseUp['cells'][string]] => [
                `c${i}`,
                room(320 + i * 10, 200, [100, 200], `c${i}`),
            ]),
        );
        const first = planOf({ cells: thirteen });
        expect(first.load.map(p => p.cell)).toEqual(['c3', 'c2', 'c4', 'c1']);
        expect(first.load).toHaveLength(4);
        /* the 4 in flight are held decoding: nothing more starts until one is in */
        const flying = first.load.map(p => held(p.cell, p.imageId, 'decoding'));
        expect(planOf({ cells: thirteen, held: flying, wasActive: true }).load).toEqual([]);
        const oneIn = flying.map((h, i) => (i === 0 ? { ...h, state: 'drawn' as const } : h));
        expect(planOf({ cells: thirteen, held: oneIn, wasActive: true }).load).toHaveLength(1);
    });
});

describe('MAP-609: which size', () => {
    const cells = cellsOf(['mid', room(350, 200, [60, 100, 200], 'mid')]);

    it.each([
        [
            1,
            'mid-100',
        ] /* 10,000 device pixels covered: 60 x 60 is under 0.75 of it, 100 x 100 isn't */,
        [2, 'mid-200'] /* 40,000: 100 x 100 is a quarter, 200 x 200 is all of it */,
        [3, 'mid-200'] /* 90,000: none has enough, so the biggest */,
    ])('MAP-609: at a device pixel ratio of %s it asks for %s', (devicePixelRatio, id) => {
        expect(ids(planOf({ cells, devicePixelRatio }).load)).toEqual([id]);
    });

    it('MAP-609: exactly 0.75 of the device pixels is enough', () => {
        /* 100 x 100 box at a ratio of 2 covers 40,000; 0.75 of it is 30,000 = 200 x 150 */
        const exact = cellsOf([
            'mid',
            {
                box: [350, 200, 100, 100],
                images: [
                    { id: 'mid-small', width: 100, height: 100 },
                    { id: 'mid-exact', width: 200, height: 150 },
                    { id: 'mid-big', width: 400, height: 400 },
                ],
            },
        ]);
        expect(ids(planOf({ cells: exact, devicePixelRatio: 2 }).load)).toEqual(['mid-exact']);
    });

    it('MAP-609: a settled other size loads that one and keeps the one on the screen until it is decoded', () => {
        const old = held('mid', 'mid-100');
        const loading = planOf({ cells, devicePixelRatio: 2, held: [old], wasActive: true });
        expect(ids(loading.load)).toEqual(['mid-200']);
        expect(ids(loading.draw)).toEqual(['mid-100']);
        expect(loading.drop).toEqual([]);
        const decoded = planOf({
            cells,
            devicePixelRatio: 2,
            held: [old, held('mid', 'mid-200')],
            wasActive: true,
        });
        expect(ids(decoded.draw)).toEqual(['mid-200']);
        expect(ids(decoded.drop)).toEqual(['mid-100']);
    });
});

describe('MAP-610: the memory budget', () => {
    const MB = 1024 * 1024;
    /* images of 1,000 x 1,000 are 4,000,000 bytes: a budget of 10 MB holds two */
    const big = (x: number, name: string) => room(x, 200, [1000], name);

    it('MAP-610: before loading past the budget the furthest out of view go first', () => {
        const cells = cellsOf(
            ['near', big(350, 'near')],
            ['out1', big(900, 'out1')],
            ['out2', big(600, 'out2')],
        );
        const plan = planOf({
            cells,
            wasActive: true,
            budgetBytes: 10 * MB,
            held: [held('out1', 'out1-1000'), held('out2', 'out2-1000')],
        });
        expect(plan.load).toEqual([{ cell: 'near', imageId: 'near-1000' }]);
        expect(plan.drop).toEqual([{ cell: 'out1', imageId: 'out1-1000' }]);
        expect(ids(plan.draw)).toEqual(['out2-1000']);
    });

    /* the two ring rooms touch half a screen round the view, not the view: ring1 is nearer the middle */
    const ringCells = cellsOf(
        ['near', big(350, 'near')],
        ['ring1', big(520, 'ring1')],
        ['ring2', big(580, 'ring2')],
    );

    it('MAP-610: a picture held in the ring makes room for one in view, the furthest going first', () => {
        const plan = planOf({
            cells: ringCells,
            wasActive: true,
            budgetBytes: 10 * MB,
            held: [held('ring1', 'ring1-1000'), held('ring2', 'ring2-1000')],
        });
        expect(plan.load).toEqual([{ cell: 'near', imageId: 'near-1000' }]);
        expect(plan.drop).toEqual([{ cell: 'ring2', imageId: 'ring2-1000' }]);
        expect(ids(plan.draw)).toEqual(['ring1-1000']);
    });

    it('MAP-610: the same with the nearer ring room held second, so a reversed order would show', () => {
        const plan = planOf({
            cells: ringCells,
            wasActive: true,
            budgetBytes: 10 * MB,
            held: [held('ring2', 'ring2-1000'), held('ring1', 'ring1-1000')],
        });
        expect(plan.drop).toEqual([{ cell: 'ring2', imageId: 'ring2-1000' }]);
    });

    it('MAP-610: a load in the ring never drops a picture in view, nor a nearer one in the ring', () => {
        const inViewHeld = planOf({
            cells: cellsOf(
                ['a', big(330, 'a')],
                ['b', big(400, 'b')],
                ['ring1', big(520, 'ring1')],
            ),
            wasActive: true,
            budgetBytes: 10 * MB,
            held: [held('a', 'a-1000'), held('b', 'b-1000')],
        });
        expect(inViewHeld).toMatchObject({ load: [], drop: [] });
        const nearerRing = planOf({
            cells: cellsOf(['ring1', big(520, 'ring1')], ['ring2', big(580, 'ring2')]),
            wasActive: true,
            budgetBytes: 6 * MB,
            held: [held('ring1', 'ring1-1000')],
        });
        expect(nearerRing).toMatchObject({ load: [], drop: [] });
    });

    it('MAP-610: held in the end never passes the budget', () => {
        const cells = cellsOf(
            ...[350, 360, 370].map((x): [string, CloseUp['cells'][string]] => [
                `c${x}`,
                big(x, `c${x}`),
            ]),
        );
        const plan = planOf({ cells, budgetBytes: 10 * MB });
        expect(plan.load.length * 4_000_000).toBeLessThanOrEqual(10 * MB);
        expect(plan.load).toHaveLength(2);
    });

    it('MAP-610: when those in view do not fit alone the biggest take their smaller image', () => {
        const two = (x: number, name: string) => room(x, 200, [500, 1000], name);
        const cells = cellsOf(['a', two(330, 'a')], ['b', two(400, 'b')]);
        /* the sizes want 1,000 x 1,000 each at 3x: 8 MB together; the budget is 6 MB */
        const plan = planOf({ cells, devicePixelRatio: 8, budgetBytes: 6 * MB });
        /* the one furthest from the middle (b) is the biggest of a tie and takes the smaller */
        expect(ids(plan.load)).toEqual(['a-1000', 'b-500']);
    });

    it('MAP-610: a picture not built does not make a built neighbour take a smaller image', () => {
        const two = (x: number, name: string) => room(x, 200, [500, 1000], name);
        const cells = cellsOf(['b', two(330, 'b')], ['a', two(400, 'a')]);
        /* both want 1,000 x 1,000 (8 MB) against 6 MB; b, nearer the middle, is not built */
        const plan = planOf({
            cells,
            devicePixelRatio: 8,
            budgetBytes: 6 * MB,
            built: new Set(['a-500', 'a-1000', 'b-500']),
        });
        expect(ids(plan.load)).toEqual(['a-1000']);
    });

    it('MAP-610: a room that still does not fit keeps its flat drawing', () => {
        const cells = cellsOf(['a', big(330, 'a')], ['b', big(400, 'b')]);
        /* 4 MB each, 6 MB to spend, no smaller image: the nearer to the middle (a) gets it */
        const plan = planOf({ cells, budgetBytes: 6 * MB });
        expect(plan.load).toEqual([{ cell: 'a', imageId: 'a-1000' }]);
        expect(JSON.stringify(plan)).not.toContain('b-1000');
        const withHeld = planOf({
            cells,
            budgetBytes: 6 * MB,
            wasActive: true,
            held: [held('b', 'b-1000')],
        });
        expect(withHeld.drop).toEqual([{ cell: 'b', imageId: 'b-1000' }]);
        expect(withHeld.draw).toEqual([]);
    });

    it('MAP-610: with no budget given it is 64 MB of width x height x 4', () => {
        expect(CLOSE_UP_BUDGET_BYTES).toBe(64 * MB);
        const cells = cellsOf(
            ['a', room(330, 200, [4096], 'a')],
            ['b', room(400, 200, [4096], 'b')],
        );
        /* 4096 x 4096 x 4 is 64 MB: only one fits */
        expect(planOf({ cells, devicePixelRatio: 3 }).load).toHaveLength(1);
    });

    it('MAP-610: the old size of a room goes when there is no room for both', () => {
        const cells = cellsOf(['a', room(350, 200, [1000, 1700], 'a')]);
        const old = held('a', 'a-1000');
        /* 1000² x 4 = 4 MB, 1700² x 4 = 11.56 MB, together over 14 MB */
        const plan = planOf({
            cells,
            devicePixelRatio: 14,
            wasActive: true,
            held: [old],
            budgetBytes: 12 * MB,
        });
        expect(plan.load).toEqual([{ cell: 'a', imageId: 'a-1700' }]);
        expect(plan.drop).toEqual([{ cell: 'a', imageId: 'a-1000' }]);
    });
});

describe('MAP-611: leaving drops them all', () => {
    const mine = [held('mid', 'mid-100'), held('far', 'far-100')];
    const cells = cellsOf(
        ['mid', room(350, 200, [100, 200], 'mid')],
        ['far', room(800, 200, [100], 'far')],
    );

    it('MAP-611: a zoom back out drops all', () => {
        const plan = planOf({ cells, zoom: 1.5, wasActive: true, held: mine });
        expect(plan.drop).toHaveLength(2);
        expect(plan).toMatchObject({ draw: [], load: [] });
    });

    it('MAP-611: a change of floor drops what was held for the other and loads the new', () => {
        const plan = planOf({ cells, floorKey: 'f2', wasActive: true, held: mine });
        expect(plan.drop).toHaveLength(2);
        expect(ids(plan.load)).toEqual(['mid-100']);
    });

    it('MAP-611: Outline drops all', () => {
        expect(planOf({ cells, mode: 'outline', wasActive: true, held: mine }).drop).toHaveLength(
            2,
        );
    });

    it('MAP-611: a picture the layer no longer names is dropped', () => {
        expect(planOf({ cells, held: [held('mid', 'gone')], wasActive: true }).drop).toEqual([
            { cell: 'mid', imageId: 'gone' },
        ]);
    });
});

describe('MAP-612: while zooming nothing is loaded and no size changes', () => {
    it('MAP-612: a pinch loads nothing and leaves what is held and drawn', () => {
        const plan = planOf({
            zooming: true,
            devicePixelRatio: 3,
            wasActive: true,
            zoom: 5,
            held: [held('mid', 'mid-100')],
        });
        expect(plan).toEqual({
            active: true,
            draw: [{ cell: 'mid', imageId: 'mid-100' }],
            load: [],
            drop: [],
        });
    });

    it('MAP-612: a pinch loads nothing even with nothing held', () => {
        expect(planOf({ zooming: true, wasActive: true }).load).toEqual([]);
    });

    it('MAP-612: a pinch near the line does not turn the pictures on or off', () => {
        expect(planOf({ zooming: true, wasActive: false, zoom: 4 }).active).toBe(false);
        expect(planOf({ zooming: true, wasActive: true, zoom: 1.2 }).active).toBe(true);
    });

    it('MAP-612: a pinch still never keeps what Outline or a cell held back may not', () => {
        const plan = planOf({
            zooming: true,
            wasActive: true,
            mode: 'outline',
            held: [held('mid', 'mid-100')],
        });
        expect(plan.draw).toEqual([]);
        expect(plan.drop).toHaveLength(1);
    });
});

describe('MAP-613: not built, or not answered', () => {
    const cells = cellsOf(['mid', room(350, 200, [100, 200], 'mid')]);

    it('MAP-613: an id the build does not list is not asked for, and appears nowhere', () => {
        const plan = planOf({ cells, built: new Set() });
        expect(plan).toMatchObject({ draw: [], load: [], drop: [] });
    });

    it('MAP-613: the chosen size not built, a smaller one built: the flat drawing stays, the smaller is not asked for', () => {
        const plan = planOf({ cells, devicePixelRatio: 2, built: new Set(['mid-100']) });
        expect(plan).toMatchObject({ draw: [], load: [], drop: [] });
    });

    it('MAP-613: when a build adds it, it is asked for', () => {
        expect(ids(planOf({ cells, built: new Set(['mid-100']) }).load)).toEqual(['mid-100']);
    });

    it.each([
        [1, 999, false],
        [1, 1000, true],
        [3, 3999, false],
        [3, 4000, true],
        [5, 14_999, false],
        [5, 15_000, true],
        [9, 15_000, true],
    ])(
        'MAP-613: %i failures, %i ms ago, asked again: %s (MAP-585 pace)',
        (failures, ago, again) => {
            const plan = planOf({
                cells,
                failed: { 'mid-100': { failures, atMs: 100_000 - ago } },
            });
            expect(plan.load).toHaveLength(again ? 1 : 0);
        },
    );

    it('MAP-613: a failed one keeps the old size on the screen meanwhile', () => {
        const plan = planOf({
            cells,
            devicePixelRatio: 2,
            wasActive: true,
            held: [held('mid', 'mid-100')],
            failed: { 'mid-200': { failures: 1, atMs: 99_999 } },
        });
        expect(plan.load).toEqual([]);
        expect(ids(plan.draw)).toEqual(['mid-100']);
    });
});
