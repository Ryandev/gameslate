import { describe, expect, it } from 'vitest';
import { farNameSpots } from './far-name-spots.js';
import { nameSpots, overlaps, placeNames, type Box } from './map-labels.js';

const NEAR_GAP = 15;

/* A phone-width map at "Everything": 14 area names (Castlevania's first castle, #565 item 6; the
 * second castle, #626 item 5) on points a few rows apart, each plate wider than the gap. */

const PHONE: Box = { left: 0, top: 0, width: 390, height: 700 };
const WIDTH = 96;
const HEIGHT = 18;

const crowd = Array.from({ length: 14 }, (_, i) => ({
    id: `area-${i}`,
    at: { x: 150 + (i % 2) * 60, y: 120 + Math.floor(i / 2) * 9 },
    width: WIDTH,
    height: HEIGHT,
}));

describe('placeNames on a crowded phone map', () => {
    it('MAP-379: 12 of the 14 names of the crowd get a spot within reach, none over another, the other two fade', () => {
        const placed = placeNames(crowd, [], PHONE);
        /* five of 14 faded before MAP-379; the reach (two widths, three heights) costs these two */
        expect(placed.filter(p => p.spot === 'hidden').map(p => p.name.id)).toEqual([
            'area-6',
            'area-10',
        ]);
        const boxes = placed.flatMap(p => (p.box ? [p.box] : []));
        expect(boxes).toHaveLength(12);
        boxes.forEach((a, i) =>
            boxes.slice(i + 1).forEach((b, j) => {
                expect(overlaps(a, b), `${i} and ${i + 1 + j}`).toBe(false);
            }),
        );
    });

    it('MAP-379: a name hides only when no spot it can try is free', () => {
        const wall: Box[] = [{ left: 0, top: 0, width: 390, height: 700 }];
        const placed = placeNames(crowd.slice(0, 3), wall, PHONE);
        expect(placed.map(p => p.spot)).toEqual(['hidden', 'hidden', 'hidden']);
    });

    it('MAP-379: a spot stays inside the map', () => {
        const edge = [{ id: 'e', at: { x: 380, y: 690 }, width: WIDTH, height: HEIGHT }];
        const [only] = placeNames(edge, [], PHONE);
        expect(only?.box).not.toBeNull();
        const b = only?.box;
        expect(b && b.left + b.width <= 390 && b.top + b.height <= 700).toBe(true);
    });

    it('MAP-379: a spot stays inside the map at its left and top edges too', () => {
        const corner = [{ id: 'c', at: { x: 5, y: 5 }, width: WIDTH, height: HEIGHT }];
        const [only] = placeNames(corner, [], PHONE);
        const b = only?.box;
        expect(b).not.toBeNull();
        expect(b && b.left >= 0 && b.top >= 0).toBe(true);
    });

    it('MAP-380: every name has its nearest spots before any takes a far one', () => {
        /* the first name's near spots are all taken by pins, so it needs a far one; the second must
         * still get its own point, which the first's far spot must not take */
        const first = { id: 'first', at: { x: 100, y: 100 }, width: WIDTH, height: HEIGHT };
        const second = {
            id: 'second',
            at: { x: 100 + 40, y: 100 + 60 },
            width: WIDTH,
            height: HEIGHT,
        };
        const ring: Box[] = [{ left: 40, top: 60, width: 120, height: 80 }];
        const placed = placeNames([first, second], ring, PHONE);
        const spotOf = (id: string) => placed.find(p => p.name.id === id)?.spot;
        expect(spotOf('second')).toEqual({ dx: 0, dy: 0 });
        expect(spotOf('first')).not.toBe('hidden');
    });

    it('MAP-380: the first name keeps its point and the next steps aside', () => {
        const [a, b] = placeNames(crowd.slice(0, 2), [], PHONE);
        expect(a?.spot).toEqual({ dx: 0, dy: 0 });
        expect(b?.spot).not.toEqual({ dx: 0, dy: 0 });
        expect(b?.spot).not.toBe('hidden');
    });
});

describe('far spots (MAP-379)', () => {
    const sizes = [
        { width: 96, height: 18 },
        { width: 40, height: 12 },
        { width: 150, height: 24 },
    ];
    it('MAP-379: no far spot is further from the point than two widths sideways or three heights up or down', () => {
        for (const size of sizes) {
            const far = farNameSpots(size, NEAR_GAP, nameSpots(size));
            expect(far.length).toBeGreaterThan(0);
            for (const s of far) {
                expect(Math.abs(s.dx)).toBeLessThanOrEqual(2 * size.width);
                expect(Math.abs(s.dy)).toBeLessThanOrEqual(3 * size.height);
            }
        }
    });

    it('MAP-379: a name that cannot sit within the reach fades rather than land beside another place', () => {
        const pile = Array.from({ length: 40 }, (_, i) => ({
            id: `p${i}`,
            at: { x: 195, y: 350 },
            width: WIDTH,
            height: HEIGHT,
        }));
        const placed = placeNames(pile, [], PHONE);
        expect(placed.some(p => p.spot === 'hidden')).toBe(true);
        for (const p of placed) {
            if (p.spot === 'hidden') continue;
            expect(Math.abs(p.spot.dx)).toBeLessThanOrEqual(2 * WIDTH);
            expect(Math.abs(p.spot.dy)).toBeLessThanOrEqual(3 * HEIGHT);
        }
    });

    it('MAP-379: no far spot is one of the near spots of the same name, and none repeats', () => {
        for (const size of sizes) {
            const near = nameSpots(size).map(s => `${s.dx},${s.dy}`);
            const far = farNameSpots(size, NEAR_GAP, nameSpots(size)).map(s => `${s.dx},${s.dy}`);
            expect(far.length).toBeGreaterThan(0);
            expect(far.filter(k => near.includes(k))).toEqual([]);
            expect(new Set(far).size).toBe(far.length);
        }
    });
});
