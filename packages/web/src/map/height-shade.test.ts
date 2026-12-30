import { describe, expect, it } from 'vitest';
import {
    HEIGHT_DARK,
    HEIGHT_LIGHT,
    HEIGHT_MID,
    easedHeight,
    groundDepth,
    heightsUrlOf,
    isWallNear,
    medianHeightWithin,
    shadeAmount,
    shadeFor,
    shadeHex,
    shadingReference,
    splitAtGround,
    groundShading,
    wallNearBand,
} from './height-shade.js';
import type { ParsedVectorFloorplan } from './floorplan.js';
import { contrast, type HeightsData } from '@mabelguide/sdk';

const REACH = 900;

describe('MAP-65: the darkest ground stands clear of the page', () => {
    /* the app's own map page, and a dark game's */
    const pages = ['#1a1b18', '#18192d'];
    it.each(pages)('on %s', page => {
        expect(contrast(HEIGHT_DARK, page)).toBeGreaterThanOrEqual(1.5);
        /* and is still told from ground at the player's own height */
        expect(contrast(HEIGHT_DARK, HEIGHT_MID)).toBeGreaterThanOrEqual(1.5);
    });
});

describe('MAP-90: the shading eases to a new height', () => {
    /* the heights shown, frame by frame, until it rests */
    const glide = (from: number, to: number) => {
        const shown = [from];
        while (shown.at(-1) !== to && shown.length < 200)
            shown.push(easedHeight(shown.at(-1) ?? from, to, REACH));
        return shown;
    };

    it.each([
        ['a climb', 0, 300],
        ['a drop', 300, -900],
    ])(
        '%s takes many small steps, never past the height, and comes to rest on it',
        (_, from, to) => {
            const shown = glide(from, to);
            expect(shown.at(-1)).toBe(to);
            expect(shown.length).toBeGreaterThan(8);
            expect(shown.length).toBeLessThan(40);
            const left = shown.map(y => (to - y) / (to - from));
            for (let i = 1; i < left.length; i++) expect(left[i]).toBeLessThan(left[i - 1] ?? 0);
            expect(Math.min(...left)).toBeCloseTo(0);
            /* no frame takes half the way: a sample is no jump */
            expect(Math.max(...left.slice(1).map((l, i) => (left[i] ?? 0) - l))).toBeLessThan(0.5);
        },
    );

    it('starts at the player\u2019s height, with nothing to ease from', () => {
        expect(easedHeight(null, 740, REACH)).toBe(740);
    });
});

describe('MAP-65: shading by height relative to the player', () => {
    it('is the same mid grey at the player’s own height, whatever the reach', () => {
        for (const reach of [1, 50, 900, 40000]) {
            expect(shadeHex(0, reach)).toBe(HEIGHT_MID);
        }
        expect(HEIGHT_MID).toBe('#5a6175');
    });

    it.each<[string, number, string]>([
        ['at the reach above', REACH, HEIGHT_LIGHT],
        ['at the reach below', -REACH, HEIGHT_DARK],
        ['far above the reach (MAP-66)', 50 * REACH, HEIGHT_LIGHT],
        ['far below the reach (MAP-66)', -50 * REACH, HEIGHT_DARK],
        ['a million times the reach above (MAP-66)', 1e6 * REACH, HEIGHT_LIGHT],
    ])('draws ground %s at the lightest or darkest grey', (_w, diff, hex) => {
        expect(shadeHex(diff, REACH)).toBe(hex);
    });

    it('takes the picture’s curve: log(1 + |d| / (reach / 30)) / log(31) of the way', () => {
        expect(shadeAmount(0, REACH)).toBe(0);
        expect(shadeAmount(30, REACH)).toBeCloseTo(Math.log(2) / Math.log(31), 12);
        expect(shadeAmount(-300, REACH)).toBeCloseTo(Math.log(11) / Math.log(31), 12);
        expect(shadeAmount(REACH, REACH)).toBeCloseTo(1, 12);
    });

    it('lightens as ground goes higher and darkens as it goes lower, never stepping', () => {
        const luma = (d: number) => {
            const [r, g, b] = shadeFor(d, REACH);
            return r + g + b;
        };
        let last = luma(-2 * REACH);
        let biggestStep = 0;
        for (let d = -2 * REACH + 1; d <= 2 * REACH; d += 1) {
            const now = luma(d);
            expect(now).toBeGreaterThanOrEqual(last);
            biggestStep = Math.max(biggestStep, now - last);
            last = now;
        }
        /* a metre of height never moves the grey by a visible step (the sum of three channels) */
        expect(biggestStep).toBeLessThan(12);
        expect(luma(1)).toBeGreaterThan(luma(0));
        expect(luma(-1)).toBeLessThan(luma(0));
    });

    it('is lighter than mid above you and darker below, on every channel', () => {
        const mid = shadeFor(0, REACH);
        shadeFor(200, REACH).forEach((c, i) => expect(c).toBeGreaterThan(mid[i] ?? 0));
        shadeFor(-200, REACH).forEach((c, i) => expect(c).toBeLessThan(mid[i] ?? 0));
    });

    it('takes no height difference that is not a number as a grey', () => {
        expect(() => shadeFor(NaN, REACH)).toThrow(/not a number/);
        expect(() => shadeFor(1, 0)).toThrow(/reach/);
        expect(() => shadeFor(1, Infinity)).toThrow(/reach/);
    });
});

describe('MAP-68: where floors overlap, the nearest to the player wins', () => {
    it('gives a smaller depth to the ground nearer the player’s height, on both sides', () => {
        const you = 100;
        const depth = (ground: number) => groundDepth(ground - you, REACH);
        expect(depth(100)).toBe(0);
        expect(depth(110)).toBeLessThan(depth(300));
        expect(depth(90)).toBeLessThan(depth(300));
        /* a tunnel 10 below beats a bridge 40 above; and the bridge 5 above beats the tunnel 30 below */
        expect(depth(90)).toBeLessThan(depth(140));
        expect(depth(105)).toBeLessThan(depth(70));
    });

    it('rounds to 1 in the depth buffer for extreme ground, which is why the test is LEQUAL', () => {
        expect(Math.fround(groundDepth(1e8, 1))).toBe(1);
    });

    it('still tells far floors apart, so beyond the reach the nearer one wins', () => {
        expect(groundDepth(2 * REACH, REACH)).toBeLessThan(groundDepth(5 * REACH, REACH));
        expect(groundDepth(1e9, REACH)).toBeLessThan(1);
    });
});

describe('MAP-69: walls near the player’s height are lines, others are not drawn', () => {
    it('takes the near distance as a fifteenth of the reach', () => {
        expect(wallNearBand(900)).toBe(60);
    });

    it.each<[string, number, number, number, boolean]>([
        ['a wall spanning the player', 90, 120, 100, true],
        ['a wall just under its feet, within the band', 20, 50, 100, true],
        ['a wall just over its head, within the band', 150, 200, 100, true],
        ['a wall exactly at the band below', 0, 40, 100, true],
        ['a wall past the band below', 0, 39, 100, false],
        ['a wall exactly at the band above', 160, 300, 100, true],
        ['a wall past the band above', 161, 300, 100, false],
        ['a wall far above', 5000, 6000, 100, false],
        ['a wall far below', -6000, -5000, 100, false],
    ])('%s', (...row) => {
        const [, bottom, top, you, drawn] = row;
        expect(isWallNear(bottom, top, you, 60)).toBe(drawn);
    });
});

describe('MAP-70: what the shading is relative to', () => {
    it('is the player’s height on the player’s floor', () => {
        expect(shadingReference({ playerY: 77, onPlayerFloor: true, floorHeight: 100 })).toBe(77);
    });

    it('is the picked floor’s own ground height when another floor is shown', () => {
        expect(shadingReference({ playerY: 77, onPlayerFloor: false, floorHeight: 100 })).toBe(100);
    });

    it('is nothing, so the SVG draws, with no player height or a picked floor with no ground', () => {
        const none = (playerY: number | undefined, onPlayerFloor: boolean) =>
            shadingReference({ playerY, onPlayerFloor, floorHeight: null });
        expect(
            shadingReference({ playerY: undefined, onPlayerFloor: true, floorHeight: 1 }),
        ).toBeNull();
        expect(none(NaN, true)).toBeNull();
        expect(none(Infinity, true)).toBeNull();
        expect(none(5, false)).toBeNull();
        /* the player's height wins on their own floor even when the floor has no ground */
        expect(none(5, true)).toBe(5);
    });
});

describe('MAP-70: the height of a picked floor is its ground’s median, not the middle of its range', () => {
    /* one triangle flat at height h */
    const flat = (h: number) => [0, 0, h, 1, 0, h, 0, 1, h];
    const grid = (...heights: number[]): HeightsData => ({
        triangles: Float32Array.from(heights.flatMap(flat)),
        walls: new Float32Array(0),
    });

    it('takes the median of the ground inside the floor’s range', () => {
        expect(medianHeightWithin(grid(10, 30, 20), [0, 100])).toBe(20);
        expect(medianHeightWithin(grid(10, 20), [0, 100])).toBe(15);
    });

    it('is not the middle of an open-ended range (a top floor ending at +100000)', () => {
        expect(medianHeightWithin(grid(400, 410, 420), [300, 100000])).toBe(410);
        expect(medianHeightWithin(grid(-3, 0, 5), [-1e6, 1e6])).toBe(0);
    });

    it('leaves out ground of the floors above and below', () => {
        expect(medianHeightWithin(grid(-500, 10, 20, 900), [0, 100])).toBe(15);
    });

    it('is nothing with no ground in range, or a range that is not numbers', () => {
        expect(medianHeightWithin(grid(500), [0, 100])).toBeNull();
        expect(medianHeightWithin(grid(5), undefined)).toBeNull();
        expect(medianHeightWithin(grid(5), [NaN, 10])).toBeNull();
        expect(medianHeightWithin(grid(), [0, 10])).toBeNull();
    });

    it('takes a triangle by its mean height', () => {
        const slope: HeightsData = {
            triangles: Float32Array.from([0, 0, 0, 1, 0, 30, 0, 1, 60]),
            walls: new Float32Array(0),
        };
        expect(medianHeightWithin(slope, [0, 100])).toBe(30);
        expect(medianHeightWithin(slope, [31, 100])).toBeNull();
    });
});

describe('MAP-71: layers under the ground stay under it', () => {
    const item = (name: string, role?: 'ground' | 'walls') => ({ name, ...(role ? { role } : {}) });
    const names = (xs: readonly { name: string }[]) => xs.map(x => x.name);

    it('splits at the first ground or walls shape, which are left out', () => {
        const parts = splitAtGround([
            item('water'),
            item('ground', 'ground'),
            item('walls', 'walls'),
            item('edge'),
        ]);
        expect(names(parts.under)).toEqual(['water']);
        expect(names(parts.over)).toEqual(['edge']);
    });

    it('keeps shapes after the first ground over it even when more ground follows', () => {
        const parts = splitAtGround([
            item('a'),
            item('g1', 'ground'),
            item('b'),
            item('g2', 'ground'),
            item('c'),
        ]);
        expect(names(parts.under)).toEqual(['a']);
        expect(names(parts.over)).toEqual(['b', 'c']);
    });

    it('has everything under when the plan has no ground or walls shape', () => {
        const parts = splitAtGround([item('a'), item('b')]);
        expect(names(parts.under)).toEqual(['a', 'b']);
        expect(parts.over).toEqual([]);
    });

    it('has everything over when the ground comes first', () => {
        const parts = splitAtGround([item('g', 'ground'), item('a')]);
        expect(parts.under).toEqual([]);
        expect(names(parts.over)).toEqual(['a']);
    });
});

describe('heightsUrlOf', () => {
    it.each([
        ['/local-assets/g/maps/act1.svg', '/local-assets/g/maps/act1.heights.bin'],
        ['/local-assets/g/maps/act1.svg?r=7', '/local-assets/g/maps/act1.heights.bin?r=7'],
    ])('%s -> %s', (svg, bin) => {
        expect(heightsUrlOf(svg)).toBe(bin);
    });
    it('is nothing for a URL that is not a drawing', () => {
        expect(heightsUrlOf('/x/maps/act1.png')).toBeNull();
    });
});

describe('MAP-70, MAP-72: when the ground is shaded', () => {
    const heights: HeightsData = { triangles: new Float32Array(9), walls: new Float32Array(0) };
    const shape = (role?: 'ground' | 'walls', cell?: string) => ({
        kind: 'path' as const,
        attrs: {},
        paint: {},
        ...(role ? { role } : {}),
        ...(cell ? { cell } : {}),
    });
    const plan = (over: Partial<ParsedVectorFloorplan> = {}): ParsedVectorFloorplan => ({
        shapes: [shape('ground'), shape('walls'), shape(undefined, 'a')],
        cellAreas: [],
        activePolys: [],
        heightsReach: 900,
        ...over,
    });

    it('is, with the plan’s reach, once the heights are in and a height is known', () => {
        expect(groundShading(plan(), heights, 12)).toEqual({ heights, reach: 900, you: 12 });
        expect(groundShading(plan(), heights, 0)?.you).toBe(0);
    });

    it.each<[string, ParsedVectorFloorplan | null, HeightsData | null, number | null]>([
        ['the plan has not loaded', null, heights, 5],
        ['the plan says no heights', plan({ heightsReach: undefined }), heights, 5],
        ['the heights have not loaded or failed their check', plan(), null, 5],
        ['there is no height to be relative to', plan(), heights, null],
        [
            'the ground is tagged with a cell, which the shading could not hide',
            plan({ shapes: [shape('ground', 'r1')] }),
            heights,
            5,
        ],
    ])('is not when %s', (_w, p, h, ref) => {
        expect(groundShading(p, h, ref)).toBeNull();
    });
});
