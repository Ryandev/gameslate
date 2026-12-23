import { describe, expect, it } from 'vitest';
import { Heap } from './heap.js';

const drain = (h: Heap) => {
    const out: number[] = [];
    for (let id = h.pop(); id !== undefined; id = h.pop()) out.push(id);
    return out;
};

describe('Heap', () => {
    it('pops ids cheapest first, whatever order they were pushed in', () => {
        const h = new Heap();
        [
            [1, 5],
            [2, 1],
            [3, 9],
            [4, 3],
            [5, 7],
            [6, 0],
            [7, 4],
        ].forEach(([id = 0, p = 0]) => h.push(id, p));
        expect(h.size).toBe(7);
        expect(drain(h)).toEqual([6, 2, 4, 7, 1, 5, 3]);
        expect(h.size).toBe(0);
    });

    it('pops every id of an equal priority before a dearer one, and nothing when empty', () => {
        const h = new Heap();
        [
            [1, 2],
            [2, 1],
            [3, 2],
            [4, 1],
            [5, 3],
            [6, 2],
        ].forEach(([id = 0, p = 0]) => h.push(id, p));
        const order = drain(h);
        expect(order.slice(0, 2).sort()).toEqual([2, 4]);
        expect(order.slice(2, 5).sort()).toEqual([1, 3, 6]);
        expect(order[5]).toBe(5);
        expect(h.pop()).toBeUndefined();
    });

    it('stays ordered when pushes and pops interleave', () => {
        const h = new Heap();
        h.push(1, 4);
        h.push(2, 2);
        expect(h.pop()).toBe(2);
        h.push(3, 1);
        h.push(4, 5);
        expect(drain(h)).toEqual([3, 1, 4]);
    });

    it('keeps an id once, at the least it was pushed for', () => {
        const h = new Heap();
        h.push(1, 5);
        h.push(2, 3);
        h.push(3, 4);
        h.push(1, 1);
        h.push(2, 9);
        expect(h.least).toBe(1);
        expect(drain(h)).toEqual([1, 2, 3]);
        expect(h.least).toBe(Infinity);
    });
});
