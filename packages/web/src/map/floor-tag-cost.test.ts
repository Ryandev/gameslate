import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as LabelBox from './label-box.js';
import { layoutTags, type TagToPlace } from './floor-tag-layout.js';

/* MAP-491: the Map lays its signs out on every render, so what that costs is held here, in boxes
 * compared: a clock would say what the machine was doing. */
const compared = vi.hoisted(() => ({ count: 0 }));
vi.mock('./label-box.js', async importOriginal => {
    const real = await importOriginal<typeof LabelBox>();
    return {
        ...real,
        overlaps: (...boxes: Parameters<typeof real.overlaps>) => {
            compared.count += 1;
            return real.overlaps(...boxes);
        },
    };
});

const bounds = { left: 0, top: 0, width: 800, height: 600 };
/* a sign with no room for its words, so a mark */
const mark = (x: number, y: number): TagToPlace => ({
    anchor: { left: x - 4, top: y - 4, width: 8, height: 8 },
    width: 900,
    height: 22,
});
const costOf = (signs: TagToPlace[], counts: Array<{ x: number; y: number }> = []): number => {
    const around = counts.map(c => ({ left: c.x - 14, top: c.y - 14, width: 28, height: 28 }));
    compared.count = 0;
    layoutTags(signs, [], bounds, { counts: around, pins: [] });
    return compared.count;
};

describe('what laying out the marks costs', () => {
    beforeEach(() => {
        compared.count = 0;
    });

    it('MAP-491: fourteen marks clear of each other try the middle first and no more', () => {
        const apart = Array.from({ length: 14 }, (_, i) => mark(40 + (i % 7) * 60, 100 + i * 20));
        expect(costOf(apart)).toBeLessThan(1_000);
    });

    it('MAP-491: fourteen crowded marks, half of them by a count, stay in bounds', () => {
        const crowd = Array.from({ length: 14 }, (_, i) => mark(100 + (i % 5) * 14, 100 + i * 7));
        const counts = Array.from({ length: 4 }, (_, i) => ({ x: 105 + i * 14, y: 110 + i * 20 }));
        expect(costOf(crowd, counts)).toBeLessThan(40_000);
    });
});
