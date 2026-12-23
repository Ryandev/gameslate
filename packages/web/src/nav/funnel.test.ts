import { describe, expect, it } from 'vitest';
import type { NavLink } from '@gameslate/sdk';
import { portal, pullTight } from './funnel.js';

describe('pullTight', () => {
    /* Regression: a line straight through one opening ended on the goal twice (the funnel pushed
     * it as a corner, then as the end), so a route's last stretch had a zero-length step. */
    it('ends on the goal once when the line goes straight through an opening', () => {
        const door: NavLink = { from: 0, to: 1, a: [100, 0], b: [100, 100], kind: 'walk' };
        expect(pullTight([140, 50], [portal(door, [140, 50], 16)], [60, 50])).toEqual([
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

describe('portal', () => {
    const door = (width: number): NavLink => ({
        from: 0,
        to: 1,
        a: [0, 0],
        b: [0, width],
        kind: 'door',
    });

    it('narrows an opening at both ends, and crosses one too narrow for that at its middle', () => {
        const ends = (width: number) =>
            portal(door(width), [-1, 0], 0.5)
                .map(p => p[1])
                .sort((a, b) => a - b);
        expect(ends(10)).toEqual([0.5, 9.5]);
        expect(ends(0.8)).toEqual([0.4, 0.4]);
    });
});
