import { describe, expect, it } from 'vitest';
import { overlaps, type Box } from './map-labels.js';
import { layoutTags, TAP_PAD, type TagPlace, type TagToPlace } from './floor-tag-layout.js';

const bounds: Box = { left: 0, top: 0, width: 390, height: 600 };
const dot = (x: number, y: number): Box => ({ left: x - 4, top: y - 4, width: 8, height: 8 });
const tag = (x: number, y: number, width = 62): TagToPlace => ({
    anchor: dot(x, y),
    width,
    height: 22,
});
const centre = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
const hits = (b: Box, p: { x: number; y: number }) =>
    p.x >= b.left && p.x < b.left + b.width && p.y >= b.top && p.y < b.top + b.height;

/* Fire-like: ten ways within a few dozen pixels, several to the same and to nearby floors */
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

/* every pair (i, j), i not j, of the placed tags that fails `bad` */
const pairs = (placed: readonly TagPlace[], bad: (a: TagPlace, b: TagPlace) => boolean) =>
    placed.flatMap((a, i) =>
        placed.flatMap((b, j) => (i !== j && bad(a, b) ? [`${i} and ${j}`] : [])),
    );

describe('layoutTags', () => {
    it('MAP-369: no two tap areas overlap and each tag centre is its own, on a crowded floor', () => {
        const placed = layoutTags(
            FIRE.map(([x, y]) => tag(x, y)),
            [],
            bounds,
        );
        expect(placed).toHaveLength(10);
        expect(pairs(placed, (a, b) => overlaps(a.tap, b.tap))).toEqual([]);
        const own = (a: TagPlace) => centre(a.side === 'dot' ? a.tap : a.label);
        expect(placed.filter(a => !hits(a.tap, own(a)))).toEqual([]);
        expect(pairs(placed, (a, b) => hits(b.tap, own(a)))).toEqual([]);
    });

    it('MAP-369: a tag with room keeps its words, on the first free side, and its tap area is the label plus a pad', () => {
        const [p] = layoutTags([tag(100, 100)], [], bounds);
        expect(p?.side).toBe('right');
        expect(p?.tap).toEqual({
            left: p!.label.left - TAP_PAD,
            top: p!.label.top - TAP_PAD,
            width: p!.label.width + 2 * TAP_PAD,
            height: p!.label.height + 2 * TAP_PAD,
        });
    });

    it('MAP-369: with no room for its words a tag keeps its dot, a tap area on its own point', () => {
        const wall = [{ left: 0, top: 0, width: 390, height: 600 }];
        const [p] = layoutTags([tag(100, 100)], wall, bounds);
        expect(p?.side).toBe('dot');
        expect(hits(p!.tap, { x: 100, y: 100 })).toBe(true);
    });

    it("MAP-369: no tap area covers another tag's point", () => {
        const placed = layoutTags([tag(100, 100), tag(140, 100), tag(150, 100)], [], bounds);
        expect(pairs(placed, (a, b) => hits(a.tap, centre(b.anchor)))).toEqual([]);
    });
});
