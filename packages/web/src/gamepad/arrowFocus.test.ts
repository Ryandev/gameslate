// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { nextControl } from './arrowFocus.js';

/* STEAMENTRY-16 (#1073, #1088): Right and Left move along a line only. jsdom has no layout, so the boxes
 * are the ones the real pages draw: a full-width row, a short button at the right on a lower line. */

afterEach(() => document.body.replaceChildren());

function box(label: string, at: [number, number, number, number]): HTMLElement {
    const [left, top, width, height] = at;
    const el = document.createElement('button');
    el.textContent = label;
    el.getBoundingClientRect = () => ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
    });
    document.body.append(el);
    return el;
}

describe('STEAMENTRY-16: Right and Left stay on their line', () => {
    it('Right from a full-width row, with nothing beside it, moves nowhere (not to a button lower down and to the right)', () => {
        const row = box('row', [0, 100, 600, 56]);
        const forget = box('Forget answer', [480, 200, 120, 44]);
        expect(nextControl([row, forget], row, 'right')).toBeNull();
        expect(nextControl([row, forget], forget, 'left')).toBeNull();
    });
    it('beside each other on a line, Right and Left still go to the one beside', () => {
        const a = box('a', [0, 100, 200, 44]);
        const b = box('b', [220, 100, 200, 44]);
        expect(nextControl([a, b], a, 'right')).toBe(b);
        expect(nextControl([a, b], b, 'left')).toBe(a);
    });
    it('Down and Up still walk a column of rows from a field above them, every one in turn', () => {
        const find = box('Find a game', [0, 0, 600, 44]);
        const rows = [0, 1, 2, 3].map(i => box(`system ${i}`, [0, 80 + i * 60, 600, 56]));
        const all = [find, ...rows];
        const seen = [find];
        for (let i = 0; i < rows.length; i++) {
            const to = nextControl(all, seen.at(-1) ?? null, 'down');
            if (to !== null) seen.push(to);
        }
        expect(seen).toEqual(all);
    });
});
