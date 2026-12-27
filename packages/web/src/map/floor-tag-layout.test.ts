import { describe, expect, it } from 'vitest';
import { overlaps, type Box } from './label-box.js';
import {
    layoutTags,
    MARK_TAP,
    TAP_PAD,
    type TagPlace,
    type TagToPlace,
} from './floor-tag-layout.js';

const bounds: Box = { left: 0, top: 0, width: 390, height: 600 };
const dot = (x: number, y: number): Box => ({ left: x - 4, top: y - 4, width: 8, height: 8 });
/* words 62 px wide, the short form (arrow and floor name) 34 */
const tag = (x: number, y: number, width = 62, shortWidth = 34): TagToPlace => ({
    anchor: dot(x, y),
    width,
    shortWidth,
    height: 22,
});
const centre = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
const hits = (b: Box, p: { x: number; y: number }) =>
    p.x >= b.left && p.x < b.left + b.width && p.y >= b.top && p.y < b.top + b.height;
const grown = (b: Box, pad: number): Box => ({
    left: b.left - pad,
    top: b.top - pad,
    width: b.width + 2 * pad,
    height: b.height + 2 * pad,
});

/* Fire-like: ten signs within a few dozen pixels, several to the same and to nearby floors */
const FIRE = [
    [120, 300],
    [140, 312],
    [160, 300],
    [180, 318],
    [200, 300],
    [150, 340],
    [170, 350],
    [190, 335],
    [130, 280],
    [210, 345],
] as const;

/* every square of this size over a dot, a pixel apart */
const squaresOver = (d: Box, size: number): Box[] => {
    const shifts = Array.from({ length: size - d.width + 1 }, (_, k) => k);
    return shifts.flatMap(dx =>
        shifts.map(dy => ({ left: d.left - dx, top: d.top - dy, width: size, height: size })),
    );
};

/* every pair (i, j), i not j, of the placed tags that fails `bad` */
const pairs = (placed: readonly TagPlace[], bad: (a: TagPlace, b: TagPlace) => boolean) =>
    placed.flatMap((a, i) =>
        placed.flatMap((b, j) => (i !== j && bad(a, b) ? [`${i} and ${j}`] : [])),
    );

describe('layoutTags', () => {
    it('MAP-369: a sign with room keeps its words, on the first free side', () => {
        const [p] = layoutTags([tag(100, 100)], [], bounds);
        expect(p?.form).toBe('full');
        expect(p?.side).toBe('right');
        expect(p?.tap).toEqual(grown(p!.label, TAP_PAD));
    });

    it('MAP-369: with room only for the shorter form, it takes that, never different words', () => {
        /* 62 px of words fit on no side of this dot, 34 fit on its right */
        const narrow: Box = { left: 0, top: 0, width: 100, height: 30 };
        const [p] = layoutTags([tag(40, 15)], [], narrow);
        expect(p?.form).toBe('short');
        expect(p?.label.width).toBe(34);
    });

    it('MAP-369: with no room for either, the arrow alone in a round mark with a 24 px tap square', () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        const [p] = layoutTags([tag(100, 100)], wall, bounds);
        expect(p?.form).toBe('mark');
        expect(p?.side).toBe('mark');
        expect(p?.tap.width).toBe(MARK_TAP);
        expect(p?.tap.height).toBe(MARK_TAP);
        expect(hits(p!.tap, { x: 100, y: 100 })).toBe(true);
    });

    it('MAP-369: a neighbour that stops it takes a mark its square, never an overlap', () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        const placed = layoutTags([tag(88, 100), tag(100, 100), tag(112, 100)], wall, bounds);
        expect(pairs(placed, (a, b) => overlaps(a.tap, b.tap))).toEqual([]);
        expect(Math.min(...placed.map(p => p.tap.width))).toBeLessThan(MARK_TAP);
    });

    it('MAP-541: two marks side by side each have 24 px, off the middle, over their own dots', () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        const placed = layoutTags([tag(100, 100), tag(112, 100)], wall, bounds);
        expect(placed.map(p => [p.form, p.tap.width, p.tap.height])).toEqual([
            ['mark', MARK_TAP, MARK_TAP],
            ['mark', MARK_TAP, MARK_TAP],
        ]);
        expect(pairs(placed, (a, b) => overlaps(a.tap, b.tap))).toEqual([]);
        expect(placed.filter(p => !hits(p.tap, centre(p.anchor)))).toEqual([]);
    });

    it('MAP-541: two ways at one spot, one with its words: both have 24 px', () => {
        const [words, mark] = layoutTags(
            [tag(100, 100), tag(100, 100)],
            [{ left: 0, top: 0, width: 97, height: 600 }],
            { left: 0, top: 80, width: 175, height: 40 },
        );
        expect([words?.form, mark?.form]).toEqual(['full', 'mark']);
        expect(mark?.tap.width).toBe(MARK_TAP);
        expect(words?.tap.height).toBeGreaterThanOrEqual(MARK_TAP);
        expect(overlaps(words!.tap, mark!.tap)).toBe(false);
    });

    it('MAP-541: a square keeps off the dot of a worded sign whose words hang away from it', () => {
        const [mark, worded] = layoutTags([tag(100, 100, 900, 900), tag(114, 100)], [], bounds);
        expect([mark?.form, worded?.form]).toEqual(['mark', 'full']);
        /* the words start past the mark's reach; only the dot is within it */
        expect(worded?.label.left).toBe(123);
        expect(mark?.tap).toEqual({ left: 86, top: 88, width: MARK_TAP, height: MARK_TAP });
    });

    it('MAP-541: with room on either side, the square lies away from a count over the mark', () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        const count = { left: 104, top: 88, width: 24, height: 24 };
        const [p] = layoutTags([tag(100, 100)], wall, bounds, { counts: [count], pins: [] });
        expect(p?.tap).toEqual({ left: 80, top: 88, width: MARK_TAP, height: MARK_TAP });
    });

    it("MAP-541: a square moved off its neighbour keeps off a pin's middle, and is smaller if it must be", () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        /* the first mark is pushed left by the second, towards the pin 16 px left of it */
        const pin = { left: 70, top: 86, width: 28, height: 28 };
        const signs = [tag(100, 100), tag(110, 100)];
        const free = layoutTags(signs, wall, bounds);
        expect(free.some(p => hits(p.tap, centre(pin)))).toBe(true);
        const placed = layoutTags(signs, wall, bounds, { counts: [], pins: [pin] });
        expect(placed.some(p => hits(p.tap, centre(pin)))).toBe(false);
        /* 22 px lie between the pin's middle and the other's dot, and that one takes one of them */
        expect(placed.map(p => p.tap.width)).toEqual([20, MARK_TAP]);
    });

    it('MAP-541: of two places as clear of the counts, the square takes the one with less of a pin', () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        const pin = { left: 106, top: 86, width: 28, height: 28 };
        const [p] = layoutTags([tag(100, 100)], wall, bounds, { counts: [], pins: [pin] });
        expect(p?.tap).toEqual({ left: 82, top: 88, width: MARK_TAP, height: MARK_TAP });
        /* a count on the other side comes first */
        const count = { left: 66, top: 88, width: 24, height: 24 };
        const [q] = layoutTags([tag(100, 100)], wall, bounds, { counts: [count], pins: [pin] });
        expect(q?.tap.left).toBe(90);
    });

    it('MAP-369: no two tap areas overlap and each sign centre is its own, on a crowded floor', () => {
        const placed = layoutTags(
            FIRE.map(([x, y]) => tag(x, y)),
            [],
            bounds,
        );
        expect(placed).toHaveLength(10);
        expect(pairs(placed, (a, b) => overlaps(a.tap, b.tap))).toEqual([]);
        const own = (a: TagPlace) => centre(a.form === 'mark' ? a.tap : a.label);
        expect(placed.filter(a => !hits(a.tap, own(a)))).toEqual([]);
        expect(pairs(placed, (a, b) => hits(b.tap, own(a)))).toEqual([]);
    });

    it('MAP-369, MAP-541: on that floor a tap square under 24 px has no 24 px free over its dot, and most signs keep words', () => {
        const placed = layoutTags(
            FIRE.map(([x, y]) => tag(x, y)),
            [],
            bounds,
        );
        const marks = placed.filter(p => p.form === 'mark');
        const unstopped = marks.filter(
            m =>
                m.tap.width < MARK_TAP &&
                squaresOver(m.anchor, MARK_TAP).some(
                    s =>
                        !placed.some(o => o !== m && (overlaps(s, o.tap) || overlaps(s, o.anchor))),
                ),
        );
        expect(unstopped).toEqual([]);
        expect(placed.filter(p => p.form !== 'mark').length).toBeGreaterThanOrEqual(5);
    });

    it("MAP-369: no tap area covers another sign's point", () => {
        const placed = layoutTags([tag(100, 100), tag(140, 100), tag(150, 100)], [], bounds);
        expect(pairs(placed, (a, b) => hits(a.tap, centre(b.anchor)))).toEqual([]);
    });
});
