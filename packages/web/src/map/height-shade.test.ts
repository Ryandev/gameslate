import { describe, expect, it } from 'vitest';
import {
    HEIGHT_DARK,
    HEIGHT_LIGHT,
    HEIGHT_MID,
    groundDepth,
    heightsUrlOf,
    isWallNear,
    shadeAmount,
    shadeFor,
    shadeHex,
    shadingReference,
    groundShading,
    wallNearBand,
} from './height-shade.js';
import type { ParsedVectorFloorplan } from './floorplan.js';
import type { HeightsData } from '@gameslate/sdk';

const REACH = 900;

describe('MAP-62: shading by height relative to the player', () => {
    it('is the same mid grey at the player’s own height, whatever the reach', () => {
        for (const reach of [1, 50, 900, 40000]) {
            expect(shadeHex(0, reach)).toBe(HEIGHT_MID);
        }
        expect(HEIGHT_MID).toBe('#5a6175');
    });

    it.each<[string, number, string]>([
        ['at the reach above', REACH, HEIGHT_LIGHT],
        ['at the reach below', -REACH, HEIGHT_DARK],
        ['far above the reach (MAP-63)', 50 * REACH, HEIGHT_LIGHT],
        ['far below the reach (MAP-63)', -50 * REACH, HEIGHT_DARK],
        ['a million times the reach above (MAP-63)', 1e6 * REACH, HEIGHT_LIGHT],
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

describe('MAP-65: where floors overlap, the nearest to the player wins', () => {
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

    it('still tells far floors apart, so beyond the reach the nearer one wins', () => {
        expect(groundDepth(2 * REACH, REACH)).toBeLessThan(groundDepth(5 * REACH, REACH));
        expect(groundDepth(1e9, REACH)).toBeLessThan(1);
    });
});

describe('MAP-66: walls near the player’s height are lines, others are not drawn', () => {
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

describe('MAP-67: what the shading is relative to', () => {
    const floor = { yRange: [0, 200] as [number, number] };
    it('is the player’s height on the player’s floor', () => {
        expect(shadingReference({ playerY: 77, onPlayerFloor: true, layer: floor })).toBe(77);
    });

    it('is the picked floor’s middle height when another floor is shown', () => {
        expect(shadingReference({ playerY: 77, onPlayerFloor: false, layer: floor })).toBe(100);
    });

    it('is nothing, so the SVG draws, with no player height or a picked floor with no range', () => {
        expect(
            shadingReference({ playerY: undefined, onPlayerFloor: true, layer: floor }),
        ).toBeNull();
        expect(shadingReference({ playerY: NaN, onPlayerFloor: true, layer: floor })).toBeNull();
        expect(shadingReference({ playerY: Infinity, onPlayerFloor: true, layer: {} })).toBeNull();
        expect(shadingReference({ playerY: 5, onPlayerFloor: false, layer: {} })).toBeNull();
        expect(
            shadingReference({ playerY: 5, onPlayerFloor: false, layer: { yRange: [NaN, 3] } }),
        ).toBeNull();
        /* the player's height wins on their own floor even when the floor has no range */
        expect(shadingReference({ playerY: 5, onPlayerFloor: true, layer: {} })).toBe(5);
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

describe('MAP-67, MAP-69: when the ground is shaded', () => {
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
