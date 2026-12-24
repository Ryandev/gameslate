import { describe, expect, it } from 'vitest';
import { canvasSizeFor, partToDraw, type PartDrawn } from './heights-part.js';

/* a map of 1000 by 500 drawing units, 10 CSS pixels a unit, seen through a 400 by 300 stage */
const vb = { w: 1000, h: 500 };
const stage = { left: 0, top: 0, width: 400, height: 300 };
const mapAt = (left: number, top: number, scale = 10) => ({
    left,
    top,
    width: 1000 * scale,
    height: 500 * scale,
});
const draw = (map: ReturnType<typeof mapAt>, drawn: PartDrawn | null = null) =>
    partToDraw({ map, stage, vb, drawn });

describe('MAP-91: the part of the map drawn', () => {
    it('is what the stage shows, with a quarter of the stage round it, not the whole map', () => {
        /* the stage's corner is 200, 100 in; 100 CSS pixels of room are 10 units */
        expect(draw(mapAt(-2000, -1000))).toEqual({
            part: { x: 190, y: 90, w: 60, h: 50 },
            scale: 10,
        });
    });

    it('stops at the map\u2019s edges, and is the whole of a map that fits the stage', () => {
        expect(draw(mapAt(0, 0)).part).toEqual({ x: 0, y: 0, w: 50, h: 40 });
        expect(draw(mapAt(20, 50, 0.3)).part).toEqual({ x: 0, y: 0, w: 1000, h: 500 });
    });

    it('stays the one drawn while a pan keeps within its room, and moves on past it', () => {
        const first = draw(mapAt(-2000, -1000));
        expect(draw(mapAt(-2090, -910), first)).toBe(first);
        const next = draw(mapAt(-2110, -1000), first);
        expect(next.part.x).toBeCloseTo(201);
    });

    it('is drawn again at another zoom, at that zoom\u2019s sharpness', () => {
        const first = draw(mapAt(-2000, -1000));
        const next = draw(mapAt(-2000, -1000, 11), first);
        expect(next).not.toBe(first);
        expect(next.scale).toBeCloseTo(11);
    });

    it('is the whole map with no stage to see it through, and with nothing of it on the stage', () => {
        const whole = { x: 0, y: 0, w: 1000, h: 500 };
        const none = partToDraw({ map: mapAt(0, 0), stage: null, vb, drawn: null });
        expect(none.part).toEqual(whole);
        expect(partToDraw({ map: mapAt(0, 0), stage: null, vb, drawn: none })).toBe(none);
        expect(draw(mapAt(5000, 0)).part).toEqual(whole);
        /* a panel not laid out yet */
        expect(draw({ left: 0, top: 0, width: 0, height: 0 }).part).toEqual(whole);
    });
});

describe('MAP-91: the canvas for a part', () => {
    it('has the screen\u2019s own pixels, two to a CSS pixel at most', () => {
        const part = { x: 0, y: 0, w: 60, h: 50 };
        expect(canvasSizeFor(part, 10, 1)).toEqual({ pxW: 600, pxH: 500, pxPerCss: 1 });
        expect(canvasSizeFor(part, 10, 3)).toEqual({ pxW: 1200, pxH: 1000, pxPerCss: 2 });
    });

    it('is never over six million pixels: a big tablet, zoomed in', () => {
        const { pxW, pxH, pxPerCss } = canvasSizeFor({ x: 0, y: 0, w: 2048, h: 1706 }, 1, 2);
        expect(pxW * pxH).toBeLessThan(6_010_000);
        expect(pxW * pxH).toBeGreaterThan(5_900_000);
        expect(pxW / pxH).toBeCloseTo(2048 / 1706, 2);
        /* still sharper than one to a CSS pixel */
        expect(pxPerCss).toBeGreaterThan(1.25);
    });

    it('is never longer than 4096 pixels, nor empty', () => {
        const long = canvasSizeFor({ x: 0, y: 0, w: 1000, h: 250 }, 10, 2);
        expect([long.pxW, long.pxH]).toEqual([4096, 1024]);
        expect(canvasSizeFor({ x: 0, y: 0, w: 1000, h: 500 }, 0, 2)).toMatchObject({
            pxW: 1,
            pxH: 1,
        });
    });
});
