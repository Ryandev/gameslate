import { describe, expect, it } from 'vitest';
import type { NavLink } from '@gameslate/sdk';
import { portal, pullTight } from './funnel.js';

describe('portal', () => {
    it('keeps the middle half of a doorway two units wide, and narrows a wide one by 16 (MAP-158)', () => {
        const small: NavLink = { from: 0, to: 1, a: [0, 0], b: [2, 0], kind: 'walk' };
        const wide: NavLink = { from: 0, to: 1, a: [0, 0], b: [100, 0], kind: 'walk' };
        const xs = (l: NavLink) => portal(l, [1, 5]).map(p => p[0]);
        expect(xs(small).sort((p, q) => p - q)).toEqual([0.5, 1.5]);
        expect(xs(wide).sort((p, q) => p - q)).toEqual([16, 84]);
    });
});

describe('pullTight', () => {
    /* Regression: a line straight through one opening ended on the goal twice (the funnel pushed
     * it as a corner, then as the end), so a route's last stretch had a zero-length step. */
    it('ends on the goal once when the line goes straight through an opening', () => {
        const door: NavLink = { from: 0, to: 1, a: [100, 0], b: [100, 100], kind: 'walk' };
        expect(pullTight([140, 50], [portal(door, [140, 50])], [60, 50])).toEqual([
            [140, 50],
            [60, 50],
        ]);
    });

    /* A stretch that starts on its goal (stairs landing right at the stop) still has two points,
     * so its leg draws and the route's next turn is the goal. */
    it('keeps both ends when the start is the goal', () => {
        expect(pullTight([60, 50], [], [60, 50])).toEqual([
            [60, 50],
            [60, 50],
        ]);
    });
});
